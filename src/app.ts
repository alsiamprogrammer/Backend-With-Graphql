import "dotenv/config";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@as-integrations/express5";
import { GraphQLError } from "graphql";
import express, { type Request } from "express";
import type { User } from "./generated/prisma/client.js";
import { prisma } from "./prisma.js";
import { hashPassword, verifyPassword } from "./security/password.js";
import { createAuthToken, verifyAuthToken } from "./security/token.js";

interface GraphQLContext {
  userId: string | null;
}

interface PublicUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

interface LoginInput {
  email: string;
  password: string;
}

interface UpdateProfileInput {
  name?: string | null;
  email?: string | null;
}

const typeDefs = `#graphql
  type User {
    id: ID!
    name: String!
    email: String!
    createdAt: String!
    updatedAt: String!
  }

  type AuthPayload {
    token: String!
    user: User!
  }

  input RegisterInput {
    name: String!
    email: String!
    password: String!
  }

  input LoginInput {
    email: String!
    password: String!
  }

  input UpdateProfileInput {
    name: String
    email: String
  }

  input DeleteAccountInput {
    password: String!
  }

  input ChangePasswordInput {
    currentPassword: String!
    newPassword: String!
  }

  type Query {
    hello: String!
    sayHello(name: String!): String!
    health: String!
    me: User
    user(id: ID!): User
    userExists(id: ID, email: String): Boolean!
  }

  type Mutation {
    register(input: RegisterInput!): AuthPayload!
    login(input: LoginInput!): AuthPayload!
    updateMyProfile(input: UpdateProfileInput!): User!
    changeMyPassword(input: ChangePasswordInput!): Boolean!
    deleteMyAccount(input: DeleteAccountInput!): Boolean!
  }
`;

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function graphQLError(message: string, code: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code } });
}

function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();

  if (
    normalized.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) {
    throw graphQLError("Enter a valid email address.", "BAD_USER_INPUT");
  }

  return normalized;
}

function validateName(name: string): string {
  const normalized = name.trim();

  if (normalized.length < 1 || normalized.length > 80) {
    throw graphQLError("Name must contain 1 to 80 characters.", "BAD_USER_INPUT");
  }

  return normalized;
}

function validatePassword(password: string): void {
  const length = Buffer.byteLength(password, "utf8");

  if (length < 8 || length > 128) {
    throw graphQLError(
      "Password must contain at least 8 and at most 128 bytes.",
      "BAD_USER_INPUT",
    );
  }
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

function requireUserId(context: GraphQLContext): string {
  if (!context.userId) {
    throw graphQLError("Sign in to perform this operation.", "UNAUTHENTICATED");
  }

  return context.userId;
}

async function requireCurrentUser(context: GraphQLContext): Promise<User> {
  const user = await prisma.user.findUnique({
    where: { id: requireUserId(context) },
  });

  if (!user) {
    throw graphQLError("Your account is no longer available.", "UNAUTHENTICATED");
  }

  return user;
}

async function getRequestUserId(request: Request): Promise<string | null> {
  const authorization = request.headers.authorization;
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);

  if (!match?.[1]) {
    return null;
  }

  return verifyAuthToken(match[1]);
}

const resolvers = {
  Query: {
    hello: () => "Hello World",
    sayHello: (_parent: unknown, args: { name: string }) =>
      `Hello, ${args.name}!`,
    health: () => "ok",
    me: async (
      _parent: unknown,
      _args: Record<string, never>,
      context: GraphQLContext,
    ): Promise<PublicUser | null> => {
      if (!context.userId) {
        return null;
      }

      const user = await prisma.user.findUnique({
        where: { id: context.userId },
      });

      return user ? toPublicUser(user) : null;
    },
    user: async (
      _parent: unknown,
      args: { id: string },
      context: GraphQLContext,
    ): Promise<PublicUser> => {
      const user = await requireCurrentUser(context);

      if (user.id !== args.id) {
        throw graphQLError("You can only view your own account.", "FORBIDDEN");
      }

      return toPublicUser(user);
    },
    userExists: async (
      _parent: unknown,
      args: { id?: string | null; email?: string | null },
      context: GraphQLContext,
    ): Promise<boolean> => {
      await requireCurrentUser(context);

      const hasId = typeof args.id === "string" && args.id.trim().length > 0;
      const hasEmail =
        typeof args.email === "string" && args.email.trim().length > 0;

      if (hasId === hasEmail) {
        throw graphQLError(
          "Provide exactly one of id or email.",
          "BAD_USER_INPUT",
        );
      }

      if (hasId) {
        return (
          (await prisma.user.findUnique({ where: { id: args.id! } })) !== null
        );
      }

      return (
        (await prisma.user.findUnique({
          where: { email: normalizeEmail(args.email!) },
        })) !== null
      );
    },
  },
  Mutation: {
    register: async (
      _parent: unknown,
      args: { input: RegisterInput },
    ): Promise<{ token: string; user: PublicUser }> => {
      const name = validateName(args.input.name);
      const email = normalizeEmail(args.input.email);
      validatePassword(args.input.password);

      try {
        const user = await prisma.user.create({
          data: {
            name,
            email,
            password: await hashPassword(args.input.password),
          },
        });

        return {
          token: await createAuthToken(user.id),
          user: toPublicUser(user),
        };
      } catch (error) {
        if (isPrismaErrorCode(error, "P2002")) {
          throw graphQLError(
            "An account with this email already exists.",
            "USER_ALREADY_EXISTS",
          );
        }

        throw error;
      }
    },
    login: async (
      _parent: unknown,
      args: { input: LoginInput },
    ): Promise<{ token: string; user: PublicUser }> => {
      const email = normalizeEmail(args.input.email);
      const user = await prisma.user.findUnique({ where: { email } });

      if (!user || !(await verifyPassword(args.input.password, user.password))) {
        throw graphQLError("Invalid email or password.", "UNAUTHENTICATED");
      }

      return {
        token: await createAuthToken(user.id),
        user: toPublicUser(user),
      };
    },
    updateMyProfile: async (
      _parent: unknown,
      args: { input: UpdateProfileInput },
      context: GraphQLContext,
    ): Promise<PublicUser> => {
      const user = await requireCurrentUser(context);
      const data: { name?: string; email?: string } = {};

      if (args.input.name !== undefined && args.input.name !== null) {
        data.name = validateName(args.input.name);
      }

      if (args.input.email !== undefined && args.input.email !== null) {
        data.email = normalizeEmail(args.input.email);
      }

      if (Object.keys(data).length === 0) {
        throw graphQLError(
          "Provide a name or email to update.",
          "BAD_USER_INPUT",
        );
      }

      try {
        const updatedUser = await prisma.user.update({
          where: { id: user.id },
          data,
        });

        return toPublicUser(updatedUser);
      } catch (error) {
        if (isPrismaErrorCode(error, "P2002")) {
          throw graphQLError(
            "An account with this email already exists.",
            "USER_ALREADY_EXISTS",
          );
        }

        throw error;
      }
    },
    changeMyPassword: async (
      _parent: unknown,
      args: { input: { currentPassword: string; newPassword: string } },
      context: GraphQLContext,
    ): Promise<boolean> => {
      const user = await requireCurrentUser(context);

      if (
        !(await verifyPassword(args.input.currentPassword, user.password))
      ) {
        throw graphQLError("Current password is incorrect.", "UNAUTHENTICATED");
      }

      validatePassword(args.input.newPassword);

      if (args.input.currentPassword === args.input.newPassword) {
        throw graphQLError(
          "New password must differ from the current password.",
          "BAD_USER_INPUT",
        );
      }

      await prisma.user.update({
        where: { id: user.id },
        data: { password: await hashPassword(args.input.newPassword) },
      });

      return true;
    },
    deleteMyAccount: async (
      _parent: unknown,
      args: { input: { password: string } },
      context: GraphQLContext,
    ): Promise<boolean> => {
      const user = await requireCurrentUser(context);

      if (!(await verifyPassword(args.input.password, user.password))) {
        throw graphQLError("Password is incorrect.", "UNAUTHENTICATED");
      }

      await prisma.user.delete({ where: { id: user.id } });
      return true;
    },
  },
};

const app = express();
const apollo = new ApolloServer<GraphQLContext>({ typeDefs, resolvers });

app.get("/", (_request, response) => {
  response.json({
    name: "Backend With GraphQL",
    graphql: "/graphql",
    health: "/health",
  });
});

app.get("/health", async (_request, response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    response.status(200).json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error("Health check could not reach PostgreSQL:", error);
    response.status(503).json({ status: "error", database: "unavailable" });
  }
});

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT ?? 5000);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }

  if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32) {
    throw new Error("Set JWT_SECRET to a random value of at least 32 characters.");
  }

  await prisma.$connect();
  await apollo.start();

  app.use(
    "/graphql",
    express.json({ limit: "16kb" }),
    expressMiddleware(apollo, {
      context: async ({ req }) => ({
        userId: await getRequestUserId(req),
      }),
    }),
  );

  const server = app.listen(port, () => {
    console.log(`GraphQL server listening at http://localhost:${port}/graphql`);
  });

  const shutdown = (signal: string): void => {
    console.log(`${signal} received; shutting down.`);
    server.close((error) => {
      if (error) {
        console.error("HTTP server shutdown failed:", error);
        process.exitCode = 1;
      }

      void apollo
        .stop()
        .then(() => prisma.$disconnect())
        .catch((shutdownError: unknown) => {
          console.error("Application shutdown failed:", shutdownError);
          process.exitCode = 1;
        });
    });
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

startServer().catch((error: unknown) => {
  console.error("Failed to start the backend:", error);
  process.exitCode = 1;
});

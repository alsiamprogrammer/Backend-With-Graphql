# Backend With GraphQL

A TypeScript GraphQL API built with Express, Apollo Server, Prisma 7, and PostgreSQL. It provides user registration and login, JWT authentication, account/profile management, and a user-existence check.

## Features

- GraphQL endpoint at `/graphql` and database readiness endpoint at `/health`.
- Register and log in with email/password.
- Passwords are stored as salted scrypt hashes and are never included in GraphQL responses.
- Authenticated profile lookup, profile update, password change, and account deletion.
- Authenticated check for whether a user exists by ID or email.
- PostgreSQL migrations managed with Prisma.

## Requirements

- Node.js 20.19+ (Node.js 22+ recommended)
- npm
- Docker Engine and Docker Compose

## Install and run

From the project directory:

```bash
npm install
cp .env.example .env
```

Set `JWT_SECRET` in `.env` to a unique random value of at least 32 characters. For example, generate one with:

```bash
openssl rand -base64 48
```

Put the generated value in `.env`. Never use the example secret in production or commit `.env`.

Start PostgreSQL, apply migrations, generate the Prisma Client, and run the backend:

```bash
npm run db:up
npm run db:migrate -- --name init
npm run build
npm run dev
```

The server listens on `http://localhost:5000` by default. Change `PORT` in `.env` to use another port.

For a production-style build:

```bash
npm run build
npm start
```

## API endpoints

- `GET /` — service information
- `GET /health` — checks that PostgreSQL is reachable
- `POST /graphql` — GraphQL API

In development, open `http://localhost:5000/graphql` in a GraphQL client to run operations.

## GraphQL examples

Register a user:

```graphql
mutation Register($input: RegisterInput!) {
  register(input: $input) {
    token
    user {
      id
      name
      email
      createdAt
    }
  }
}
```

Variables:

```json
{
  "input": {
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "password": "a-long-password"
  }
}
```

Log in to receive a token:

```graphql
mutation Login($input: LoginInput!) {
  login(input: $input) {
    token
    user {
      id
      name
      email
    }
  }
}
```

For authenticated operations, send the token in the HTTP header:

```text
Authorization: Bearer <token>
```

Check whether a user exists by email or ID (provide exactly one):

```graphql
query {
  userExists(email: "ada@example.com")
}
```

Read your own profile:

```graphql
query {
  me {
    id
    name
    email
    createdAt
    updatedAt
  }
}
```

Update your profile:

```graphql
mutation {
  updateMyProfile(input: { name: "Ada Byron" }) {
    id
    name
    email
  }
}
```

Change your password:

```graphql
mutation {
  changeMyPassword(
    input: {
      currentPassword: "a-long-password"
      newPassword: "another-long-password"
    }
  )
}
```

Delete your account (requires your current password):

```graphql
mutation {
  deleteMyAccount(input: { password: "another-long-password" })
}
```

The `userExists` operation requires authentication. It can reveal account existence to signed-in users, so add stricter authorization or remove it before exposing this API publicly.

## Database and Docker

Check the PostgreSQL container:

```bash
docker compose ps
docker compose logs -f postgres
```

Connect to the database from your host:

```bash
docker exec -it bwg-db psql -U myuser -d mydatabase
```

At the `mydatabase=#` prompt, inspect databases and tables:

```text
\l
\dt
\d "user"
```

Inspect user records without selecting password hashes:

```sql
SELECT id, name, email, "createdAt", "updatedAt" FROM "user";
```

Prisma Studio provides a graphical database browser:

```bash
npm run db:studio
```

Useful migration commands:

```bash
npm run db:status
npm run db:migrate -- --name describe_your_change
npm run db:deploy
```

Use `db:migrate` for local development. Use `db:deploy` to apply committed migrations in a deployment environment.

Stop PostgreSQL while keeping its data:

```bash
npm run db:down
```

The database is stored in the `postgres_data` Docker volume. `docker compose down -v` deletes that volume and all database data; only use it when you intentionally want to erase the local database.

## Available npm scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Compile TypeScript in watch mode and run the API |
| `npm run build` | Generate Prisma Client and compile TypeScript |
| `npm start` | Run the compiled server |
| `npm test` | Build and run tests |
| `npm run db:up` / `npm run db:down` | Start/stop PostgreSQL |
| `npm run db:migrate -- --name <name>` | Create and apply a development migration |
| `npm run db:deploy` | Apply existing migrations |
| `npm run db:status` | Show migration status |
| `npm run db:studio` | Open Prisma Studio |

## Notes

- The Docker Compose database credentials are for local development only. Change them and use managed secrets for deployment.
- The existence check is intended for learning/development and can enable account enumeration.
- JWTs expire after one hour. This project does not implement refresh tokens, email verification, password reset, or role-based administration.
- Add rate limiting, CORS policy, monitoring, and deployment-specific hardening before exposing the API to the public internet.
- Never return or log password hashes, JWTs, or production secrets.

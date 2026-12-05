import express from "express";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@as-integrations/express5";
import axios from "axios";


const app = express();



const typeDefs = `#graphql
    type Query {
        hello: String
        sayHello(name: String!): String
    }
`;

const resolvers = {
    Query: {
        hello: () => "Hello World",

        sayHello: (_parent: unknown, { name }: { name: string }) =>
            `Hello, ${name}!`,
    }
};

async function startApolloServer() {

    const gqlServer = new ApolloServer({
        typeDefs,
        resolvers
    })
    
    await gqlServer.start();
    
    app.use(express.json());
    app.use("/graphql", expressMiddleware(gqlServer));
    
    
    app.get("/", (req, res) => {
        res.send("Hello World");
    })

    const PORT = Number(process.env.PORT) || 5000;
    
    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    })


}

startApolloServer()
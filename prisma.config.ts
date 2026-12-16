import "dotenv/config";
import { defineConfig } from "prisma/config";

const host = process.env.DATABASE_HOST || "localhost";
const port = process.env.DATABASE_PORT || "3306";
const user = process.env.DATABASE_USER || "root";
const password = process.env.DATABASE_PASSWORD || "";
const database = process.env.DATABASE_NAME || "incluniv_db";

function createDatabaseUrl(databaseName: string): string {
  const encodedUser = encodeURIComponent(user);
  const encodedPassword = encodeURIComponent(password);
  const encodedDatabase = encodeURIComponent(databaseName);

  return `mysql://${encodedUser}:${encodedPassword}@${host}:${port}/${encodedDatabase}`;
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: createDatabaseUrl(database),
    shadowDatabaseUrl: createDatabaseUrl("incluniv_shadow"),
  },
});
import prisma from "./src/config/prisma";

async function main() {
  try {
    const result = await prisma.$queryRaw`SELECT 1 AS ok`;
    console.log("PRISMA DATABASE CONNECTION SUCCESS:", result);
  } catch (error) {
    console.error("PRISMA DATABASE CONNECTION FAILED:");
    console.error(error);
  } finally {
    await prisma.$disconnect();
  }
}

main();

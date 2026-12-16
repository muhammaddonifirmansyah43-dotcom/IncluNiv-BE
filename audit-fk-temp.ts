import { prisma } from "./src/config/prisma";

async function main() {
  const settings = await prisma.$queryRaw<
    Array<{ Variable_name: string; Value: string }>
  >`SHOW VARIABLES LIKE 'lower_case_table_names'`;

  console.table(settings);

  const structure = await prisma.$queryRawUnsafe(
    "SHOW CREATE TABLE `passwordresettoken`"
  );

  console.dir(structure, { depth: null });
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });

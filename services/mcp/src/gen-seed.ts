import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { seedSql } from "./seed-sql.js";

writeFileSync(fileURLToPath(new URL("../../../supabase/seed.sql", import.meta.url)), seedSql());

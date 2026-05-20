import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@bot-tele/db";

const DEFAULT_RATE_VND_PER_USD = 26000n;
const DEFAULT_TIMEZONE_OFFSET = "+07:00";
const LOGIN_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const sqlPath = path.resolve(options.file);
  const sql = await readFile(sqlPath, "utf8");
  const columns = parseUsersTableColumns(sql);
  const legacyRows = parseLegacyUsers(sql, columns);

  let existingState = {
    loginNames: new Set(),
    emails: new Set()
  };
  let existingStateWarning = null;

  try {
    existingState = await loadExistingState();
  } catch (error) {
    if (options.apply) {
      throw error;
    }

    existingStateWarning = error instanceof Error ? error.message : String(error);
  }

  const plan = buildImportPlan(legacyRows, existingState, options.rateVndPerUsd);
  printSummary(plan, sqlPath, options.apply, existingStateWarning);

  if (!options.apply) {
    await prisma.$disconnect();
    return;
  }

  for (const user of plan.importableUsers) {
    await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          loginName: user.loginName,
          email: user.email,
          passwordHash: user.passwordHash,
          username: user.displayName,
          languageCode: user.languageCode,
          isOrderBlocked: user.isOrderBlocked,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt
        }
      });

      await tx.userWallet.create({
        data: {
          userId: created.id,
          balanceVnd: user.balanceMinorUnits
        }
      });

      if (user.balanceMinorUnits > 0n) {
        await tx.balanceLedger.create({
          data: {
            userId: created.id,
            ledgerType: "admin_adjust_credit",
            currencyCode: "USD",
            amount: user.balanceMinorUnits,
            balanceBefore: 0n,
            balanceAfter: user.balanceMinorUnits,
            referenceType: "legacy_user_import",
            note: `Imported from legacy users.sql (legacy id ${user.legacyId}, old balance ${user.legacyBalanceRaw} VND, rate 26000 VND/USD).`,
            createdAt: user.createdAt
          }
        });
      }
    });
  }

  console.log("");
  console.log(`Imported ${plan.importableUsers.length} users into the current database.`);
  await prisma.$disconnect();
}

function parseArgs(args) {
  const fileArg = getArgValue(args, "--file");
  const rateArg = getArgValue(args, "--rate-vnd-per-usd");

  if (!fileArg) {
    throw new Error("Missing required --file argument.");
  }

  const rateVndPerUsd = rateArg ? BigInt(rateArg) : DEFAULT_RATE_VND_PER_USD;

  if (rateVndPerUsd <= 0n) {
    throw new Error("--rate-vnd-per-usd must be a positive integer.");
  }

  return {
    file: fileArg,
    apply: args.includes("--apply"),
    rateVndPerUsd
  };
}

function getArgValue(args, name) {
  const index = args.indexOf(name);

  if (index === -1 || index === args.length - 1) {
    return null;
  }

  return args[index + 1];
}

function parseUsersTableColumns(sql) {
  const createTableMatch = sql.match(/CREATE TABLE `users`\s*\(([\s\S]*?)\)\s*ENGINE\s*=/);

  if (!createTableMatch) {
    throw new Error("Could not find CREATE TABLE `users` block.");
  }

  return createTableMatch[1]
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*`([^`]+)`/))
    .filter(Boolean)
    .map((match) => match[1]);
}

function parseLegacyUsers(sql, columns) {
  const rows = [];
  const insertLines = sql
    .split(/\r?\n/)
    .filter((line) => line.startsWith("INSERT INTO `users` VALUES "));

  for (const line of insertLines) {
    const valuesChunk = line.slice("INSERT INTO `users` VALUES ".length).replace(/;\s*$/, "");
    const tuples = parseInsertTupleChunk(valuesChunk);

    for (const tuple of tuples) {
      if (tuple.length !== columns.length) {
        throw new Error(`Tuple column count mismatch. Expected ${columns.length}, got ${tuple.length}.`);
      }

      rows.push(Object.fromEntries(columns.map((column, index) => [column, tuple[index]])));
    }
  }

  return rows;
}

function parseInsertTupleChunk(chunk) {
  const tuples = [];
  let index = 0;

  while (index < chunk.length) {
    if (chunk[index] === "(") {
      index += 1;
      const values = [];

      while (index < chunk.length) {
        index = skipWhitespace(chunk, index);
        const parsed = parseSqlValue(chunk, index);
        values.push(parsed.value);
        index = skipWhitespace(chunk, parsed.nextIndex);

        if (chunk[index] === ",") {
          index += 1;
          continue;
        }

        if (chunk[index] === ")") {
          index += 1;
          break;
        }

        throw new Error(`Unexpected token while parsing SQL tuple near index ${index}.`);
      }

      tuples.push(values);
      continue;
    }

    index += 1;
  }

  return tuples;
}

function parseSqlValue(chunk, startIndex) {
  if (chunk[startIndex] === "'") {
    return parseQuotedSqlString(chunk, startIndex);
  }

  let index = startIndex;

  while (index < chunk.length && chunk[index] !== "," && chunk[index] !== ")") {
    index += 1;
  }

  const raw = chunk.slice(startIndex, index).trim();

  if (raw === "NULL") {
    return { value: null, nextIndex: index };
  }

  return { value: raw, nextIndex: index };
}

function parseQuotedSqlString(chunk, startIndex) {
  let value = "";
  let index = startIndex + 1;

  while (index < chunk.length) {
    const char = chunk[index];

    if (char === "\\") {
      const next = chunk[index + 1];
      value += decodeEscapedSqlChar(next);
      index += 2;
      continue;
    }

    if (char === "'" && chunk[index + 1] === "'") {
      value += "'";
      index += 2;
      continue;
    }

    if (char === "'") {
      return { value, nextIndex: index + 1 };
    }

    value += char;
    index += 1;
  }

  throw new Error("Unterminated SQL string literal.");
}

function decodeEscapedSqlChar(char) {
  switch (char) {
    case "0":
      return "\0";
    case "n":
      return "\n";
    case "r":
      return "\r";
    case "t":
      return "\t";
    case "Z":
      return "\u001a";
    default:
      return char;
  }
}

function skipWhitespace(value, index) {
  let nextIndex = index;

  while (nextIndex < value.length && /\s/.test(value[nextIndex])) {
    nextIndex += 1;
  }

  return nextIndex;
}

async function loadExistingState() {
  const users = await prisma.user.findMany({
    select: {
      loginName: true,
      email: true
    }
  });

  return {
    loginNames: new Set(users.map((user) => user.loginName).filter(Boolean)),
    emails: new Set(users.map((user) => user.email).filter(Boolean))
  };
}

function buildImportPlan(legacyRows, existingState, rateVndPerUsd) {
  const summary = {
    totalRows: legacyRows.length,
    readyToImport: 0,
    skippedInvalidLogin: 0,
    skippedDuplicateLogin: 0,
    nullEmailCount: 0,
    invalidEmailCount: 0,
    duplicateEmailCount: 0,
    missingPasswordCount: 0,
    nonZeroBalanceUsers: 0,
    totalImportedBalanceMinor: 0n
  };

  const invalidLoginSamples = [];
  const duplicateLoginSamples = [];
  const seenLogins = new Set(existingState.loginNames);
  const seenEmails = new Set(existingState.emails);
  const importableUsers = [];

  for (const row of legacyRows) {
    const legacyId = String(row.id ?? "").trim();
    const loginName = String(row.username ?? "").trim().toLowerCase();

    if (!LOGIN_NAME_PATTERN.test(loginName)) {
      summary.skippedInvalidLogin += 1;
      if (invalidLoginSamples.length < 20) {
        invalidLoginSamples.push({ legacyId, loginName: String(row.username ?? "") });
      }
      continue;
    }

    if (seenLogins.has(loginName)) {
      summary.skippedDuplicateLogin += 1;
      if (duplicateLoginSamples.length < 20) {
        duplicateLoginSamples.push({ legacyId, loginName });
      }
      continue;
    }

    seenLogins.add(loginName);

    const normalizedEmail = normalizeLegacyEmail(row.email);
    let email = normalizedEmail;

    if (!normalizedEmail) {
      summary.nullEmailCount += 1;
      email = null;
    } else if (!isValidEmail(normalizedEmail)) {
      summary.invalidEmailCount += 1;
      email = null;
    } else if (seenEmails.has(normalizedEmail)) {
      summary.duplicateEmailCount += 1;
      email = null;
    } else {
      seenEmails.add(normalizedEmail);
    }

    const passwordHash = String(row.password ?? "").trim() || null;

    if (!passwordHash) {
      summary.missingPasswordCount += 1;
    }

    const balanceMinorUnits = convertLegacyVndToUsdMinorUnits(row.money ?? "0.00", rateVndPerUsd);

    if (balanceMinorUnits > 0n) {
      summary.nonZeroBalanceUsers += 1;
      summary.totalImportedBalanceMinor += balanceMinorUnits;
    }

    importableUsers.push({
      legacyId,
      loginName,
      email,
      passwordHash,
      displayName: pickDisplayName(row),
      languageCode: pickLanguageCode(row.telegram_lang),
      isOrderBlocked: parseIntegerFlag(row.banned),
      createdAt: parseLegacyDate(row.create_date),
      updatedAt: parseLegacyDate(row.update_date),
      legacyBalanceRaw: String(row.money ?? "0.00"),
      balanceMinorUnits
    });
  }

  summary.readyToImport = importableUsers.length;

  return {
    summary,
    invalidLoginSamples,
    duplicateLoginSamples,
    importableUsers
  };
}

function normalizeLegacyEmail(rawValue) {
  const value = String(rawValue ?? "").trim().toLowerCase();
  return value || null;
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function pickDisplayName(row) {
  const preferred = [row.prefix_fullname, row.fullname]
    .map((value) => String(value ?? "").trim())
    .find(Boolean);

  return preferred || String(row.username ?? "").trim() || null;
}

function pickLanguageCode(rawValue) {
  const value = String(rawValue ?? "").trim().toLowerCase();
  return value && value.length <= 10 ? value : "vi";
}

function parseIntegerFlag(rawValue) {
  return Number(rawValue ?? 0) !== 0;
}

function parseLegacyDate(rawValue) {
  const value = String(rawValue ?? "").trim();

  if (!value) {
    return new Date();
  }

  return new Date(value.replace(" ", "T") + DEFAULT_TIMEZONE_OFFSET);
}

function convertLegacyVndToUsdMinorUnits(rawValue, rateVndPerUsd) {
  const vndMinorUnits = decimalStringToMinorUnits(String(rawValue ?? "0.00"), 2);
  return divideRounded(vndMinorUnits, rateVndPerUsd);
}

function decimalStringToMinorUnits(rawValue, scale) {
  const normalized = rawValue.trim();
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [wholePart, fractionalPart = ""] = unsigned.split(".");
  const paddedFraction = `${fractionalPart}0000000000`.slice(0, scale);
  const whole = BigInt(wholePart || "0");
  const fraction = BigInt(paddedFraction || "0");
  const minorUnits = whole * 10n ** BigInt(scale) + fraction;

  return negative ? -minorUnits : minorUnits;
}

function divideRounded(value, divisor) {
  if (value >= 0n) {
    return (value + divisor / 2n) / divisor;
  }

  return -((-value + divisor / 2n) / divisor);
}

function formatUsdMinorUnits(minorUnits) {
  const negative = minorUnits < 0n;
  const absolute = negative ? -minorUnits : minorUnits;
  const dollars = absolute / 100n;
  const cents = String(absolute % 100n).padStart(2, "0");
  return `${negative ? "-" : ""}${dollars}.${cents}`;
}

function printSummary(plan, sqlPath, apply, existingStateWarning) {
  const { summary, importableUsers, invalidLoginSamples, duplicateLoginSamples } = plan;
  const sample = importableUsers.slice(0, 5).map((user) => ({
    legacyId: user.legacyId,
    loginName: user.loginName,
    email: user.email,
    hasPassword: Boolean(user.passwordHash),
    balance: formatUsdMinorUnits(user.balanceMinorUnits)
  }));

  console.log("");
  console.log(apply ? "Legacy user import (apply mode)" : "Legacy user import (dry-run)");
  console.log(`Source file: ${sqlPath}`);
  if (existingStateWarning) {
    console.log(`DB state warning: ${existingStateWarning}`);
  }
  console.log(`Rows parsed: ${summary.totalRows}`);
  console.log(`Users ready to import: ${summary.readyToImport}`);
  console.log(`Skipped invalid login: ${summary.skippedInvalidLogin}`);
  console.log(`Skipped duplicate login: ${summary.skippedDuplicateLogin}`);
  console.log(`Users with null email: ${summary.nullEmailCount}`);
  console.log(`Users with invalid email set to null: ${summary.invalidEmailCount}`);
  console.log(`Users with duplicate email set to null: ${summary.duplicateEmailCount}`);
  console.log(`Users with missing password: ${summary.missingPasswordCount}`);
  console.log(`Users with non-zero imported balance: ${summary.nonZeroBalanceUsers}`);
  console.log(`Total imported balance (USD): ${formatUsdMinorUnits(summary.totalImportedBalanceMinor)}`);
  console.log("");
  console.log("Sample import rows:");
  console.table(sample);

  if (invalidLoginSamples.length > 0) {
    console.log("Invalid login samples:");
    console.table(invalidLoginSamples);
  }

  if (duplicateLoginSamples.length > 0) {
    console.log("Duplicate login samples:");
    console.table(duplicateLoginSamples);
  }
}

await main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exitCode = 1;
});

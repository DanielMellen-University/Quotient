import { readFileSync, writeFileSync } from "node:fs";
import { nativeCorpusTests } from "./native-corpus.mjs";

if (process.argv.length !== 3) {
  throw new Error("usage: node engine/tests/write-native-corpus.mjs NEW_TEST_FILE.blood");
}
const helpers = readFileSync(new URL("./native-corpus.blood.in", import.meta.url), "utf8");
writeFileSync(process.argv[2], `${helpers}\n${nativeCorpusTests()}`, { flag: "wx" });

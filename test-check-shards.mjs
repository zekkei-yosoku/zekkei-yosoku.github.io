import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const env = (o) => ({ ...process.env, SKIP_UNIT: "1", SKIP_BROWSER: "", LIST: "1", SHARD: "", ...o });
const names = (o = {}) => execFileSync("bash", ["tools/run-trial-checks.sh"], { env: env(o), encoding: "utf8" }).trim().split("\n");
const COMMON = ["source-check", "overlap-check", "build-check"];

test("GitHubの組を全部合わせると、画面の確認が1回ずつ、抜けなく回る", () => {
  const yml = readFileSync(".github/workflows/checks.yml", "utf8"), shards = JSON.parse(yml.match(/shard: (\[.*\])/)[1]);
  const all = names().filter((n) => !COMMON.includes(n)), split = shards.flatMap((SHARD) => names({ SHARD }).filter((n) => !COMMON.includes(n)));
  const count = Number(shards[0].split("/")[1]);
  assert.deepEqual(shards, Array.from({ length: count }, (_, i) => `${i + 1}/${count}`));
  assert.ok(all.length >= 41, `確認の数 ${all.length}`);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual([...split].sort(), [...all].sort());
  const only = yml.match(/if: matrix\.shard == '(.+)'/)[1];
  assert.ok(shards.includes(only), "共有リンクの確認が、どの組でも回らない");
});
test("組の書き方が違う時は、何も回さず失敗する", () => {
  for (const SHARD of ["4/3", "0/3", "x", "1"]) assert.equal(spawnSync("bash", ["tools/run-trial-checks.sh"], { env: env({ SHARD }) }).status, 2, SHARD);
});

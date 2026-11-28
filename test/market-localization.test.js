const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "market-localization.js"), "utf8"), context);
const { fallbackPhoto, localizePlace, localizeProduceName } = context.window.marketLocalization;

test("localizes common produce names and demo suffixes", () => {
  assert.equal(localizeProduceName("Tomatoes (test)", "gu"), "ટામેટાં (નમૂનો)");
  assert.equal(localizeProduceName("Tomatoes", "hi"), "टमाटर");
  assert.equal(localizeProduceName("Vegetables", "hi"), "सब्ज़ियाँ");
  assert.equal(localizeProduceName("Groundnut", "gu"), "મગફળી");
});

test("localizes known place names without altering unknown location text", () => {
  assert.equal(localizePlace("Anand, Gujarat", "gu"), "આણંદ, ગુજરાત");
  assert.equal(localizePlace("Farm 12, Anand, Gujarat", "gu"), "Farm 12, આણંદ, ગુજરાત");
});

test("chooses a matching photo for common produce without one", () => {
  assert.equal(fallbackPhoto("Tomatoes"), "/assets/tomatoes.jpg");
  assert.equal(fallbackPhoto("Mango"), "/assets/mangoes.jpg");
  assert.equal(fallbackPhoto("Unknown crop"), "/assets/farm-field.jpg");
});

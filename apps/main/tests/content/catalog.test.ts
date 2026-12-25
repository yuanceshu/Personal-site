import { test } from "node:test";
import assert from "node:assert/strict";
import { getWork, getWorksByCategory, works } from "../../content/projects/catalog";
import { demos } from "../../content/projects/demos/catalog";

test("work metadata has unique ids and valid parent relationships", () => {
  assert.equal(new Set(works.map((work) => work.id)).size, works.length);
  for (const work of works) {
    assert.equal(getWork(work.id), work);
    if (work.parentId) assert.ok(works.some((parent) => parent.id === work.parentId));
  }
});

test("current content categories map to stable work entities", () => {
  assert.deepEqual(getWorksByCategory("industry").map((work) => work.id), [
    "demos",
    "island-travel",
    "restaurant-ai",
    "linquan",
    "finance-assistant",
    "medical-ai",
    "qintai-ticketing",
    "heating",
    "retail-analysis",
  ]);
  assert.deepEqual(getWorksByCategory("teaching").map((work) => work.id), ["project-000"]);
  assert.deepEqual(getWorksByCategory("experiment").map((work) => work.id), [
    "ai-solution-lab",
    "ui-lab",
    "ai-life-comics",
    "mahjong-tutorial",
  ]);
  assert.deepEqual(getWorksByCategory("creation").map((work) => work.id), ["jingmiansen"]);
  assert.equal(getWork("jingmiansen").linkType, "standalone-app");
});

test("every industry demo entry explains its usable capabilities", () => {
  assert.equal(demos.length, 8);
  for (const demo of demos) {
    assert.ok(demo.audience);
    assert.ok(demo.cover.label);
    assert.ok(demo.featureGroups.length >= 2);
    assert.ok(demo.featureGroups.every((group) => group.label && group.items.length >= 2));
    assert.ok(demo.featureGroups.flatMap((group) => group.items).length >= 4);
    assert.ok(demo.collection.category);
    assert.ok(demo.collection.description);
    assert.equal(demo.collection.features.length, 6);
    assert.match(demo.collection.image, /^\/projects\/demos\/collection\/.+\.(jpg|svg)$/);
    assert.match(demo.href, /^\/works\/demos\//);
  }
});

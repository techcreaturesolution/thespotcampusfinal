import test from "node:test";
import assert from "node:assert/strict";
import {
  extractCompanyDomain,
  normalizeCompanyName,
  normalizeRegistrationNumber,
} from "../src/modules/company/company.model.js";
import {
  ALLOWED_STATUS_TRANSITIONS,
  validateSafeHttpUrl,
} from "../src/modules/company/company.master.service.js";
import { COMPANY_MASTER_STATUS, COMPANY_TYPES } from "../src/utils/constants.js";

test("S2-01 normalizers: normalize company name, registration number, and website domain accurately", () => {
  assert.equal(normalizeCompanyName("  Tech   Creature  Solutions  "), "tech creature solutions");
  assert.equal(normalizeRegistrationNumber("  l17110 gj 2024 ptc "), "L17110GJ2024PTC");
  assert.equal(extractCompanyDomain("https://www.TechCreature.io/careers"), "techcreature.io");
  assert.equal(extractCompanyDomain("acmepvt.com"), "acmepvt.com");
});

test("S2-01 URL validation: allows http/https and blocks dangerous protocols", () => {
  assert.equal(validateSafeHttpUrl("https://company.com/about"), "https://company.com/about");
  assert.equal(validateSafeHttpUrl(""), "");
  assert.throws(() => validateSafeHttpUrl("javascript:alert(1)"), { statusCode: 400 });
  assert.throws(() => validateSafeHttpUrl("data:text/html,xss"), { statusCode: 400 });
});

test("S2-01 enums & lifecycle transitions: Archived is terminal and canonical types exist", () => {
  assert.ok(COMPANY_TYPES.includes("Private"));
  assert.ok(COMPANY_TYPES.includes("Startup"));
  assert.ok(COMPANY_TYPES.includes("LLP"));
  assert.deepEqual(ALLOWED_STATUS_TRANSITIONS[COMPANY_MASTER_STATUS.ARCHIVED], []);
  assert.ok(
    ALLOWED_STATUS_TRANSITIONS[COMPANY_MASTER_STATUS.ACTIVE].includes(
      COMPANY_MASTER_STATUS.SUSPENDED,
    ),
  );
});

// Local database security test — no Docker, no Supabase account needed.
//
//   cd sql/tests/local && npm install && npm test
//
// Spins up Postgres 17 in-process (PGlite), stubs the Supabase platform pieces,
// applies the repo SQL in deployment order (SUPABASE_DEPLOY.md), applies
// 08_security_hardening.sql, 09_account_deletion.sql and 10_realtime.sql twice
// each (idempotency; also 11_member_privacy.sql and 12_share_link_credit.sql), then runs sql/tests/security_checks.sql.
// Exit code 0 = all checks passed.

import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');

// Order the files were applied to the live project (see SUPABASE_DEPLOY.md).
const BASELINE = [
  '01_schema.sql',
  '02_rls.sql',
  '03_referral_payout.sql',
  '05_chunks_and_guest_responses.sql',
  '07_post_commissions.sql',
  'fix_users_rls_and_register.sql',
  'fix_projects_rls_recursion.sql',
  'sql/subscriptions_card_on_file.sql',
  'sql/stripe_pay_per_use.sql',
  'sql/messages_rls_fix.sql',
  'sql/messages_enhancements.sql',
  'sql/open_to_linqsync_partnership.sql',
  'sql/project_authority_confirmation.sql',
  'sql/project_attachments_storage.sql',
  'sql/guest_response_insert_policy.sql',
  'sql/invite_status_on_response.sql',
  'sql/two_tier_free_model.sql',
  // register_user's signature changed between patches (default removed), so a
  // plain CREATE OR REPLACE fails; drop it first like a manual re-run would.
  { sql: 'DROP FUNCTION IF EXISTS public.register_user(jsonb);', label: '(drop old register_user)' },
  'sql/signup_referrer_lookup.sql',
  // Only the helper function: the seeding part needs real signed-up members.
  {
    label: 'sql/dev/seed_demo_projects.sql (seed_demo_project_extras only)',
    sql: (() => {
      const text = readFileSync(resolve(repo, 'sql/dev/seed_demo_projects.sql'), 'utf8');
      return text.slice(0, text.indexOf('$$;') + 3);
    })(),
  },
];

const db = new PGlite({ extensions: { pgcrypto } });

async function apply(item) {
  const label = typeof item === 'string' ? item : item.label;
  const sql = typeof item === 'string' ? readFileSync(resolve(repo, item), 'utf8') : item.sql;
  try {
    await db.exec(sql);
    console.log(`  ok    ${label}`);
  } catch (err) {
    console.error(`  FAIL  ${label}\n        ${err.message}`);
    process.exit(1);
  }
}

console.log('Supabase stub');
await apply('sql/tests/local/supabase_stub.sql');

console.log('Baseline schema (as deployed before hardening)');
for (const item of BASELINE) await apply(item);

// `npm test -- --baseline` skips the migration to show the exploits succeeding
// on the pre-hardening schema (the checks are expected to FAIL in that mode).
const baseline = process.argv.includes('--baseline');

if (baseline) {
  console.log('Hardening migration SKIPPED (--baseline): failures below are the original holes');
} else {
  console.log('Hardening migrations (08, 09, 10, 11, 12)');
  await apply('sql/08_security_hardening.sql');
  await apply({ sql: readFileSync(resolve(repo, 'sql/08_security_hardening.sql'), 'utf8'), label: 'sql/08_security_hardening.sql (re-run: idempotent)' });
  await apply('sql/09_account_deletion.sql');
  await apply({ sql: readFileSync(resolve(repo, 'sql/09_account_deletion.sql'), 'utf8'), label: 'sql/09_account_deletion.sql (re-run: idempotent)' });
  await apply('sql/10_realtime.sql');
  await apply({ sql: readFileSync(resolve(repo, 'sql/10_realtime.sql'), 'utf8'), label: 'sql/10_realtime.sql (re-run: idempotent)' });
  await apply('sql/11_member_privacy.sql');
  await apply('sql/12_share_link_credit.sql');
  // Re-running any earlier migration afterwards must not reopen what 11 and 12 close.
  for (const file of ['sql/08_security_hardening.sql', 'sql/09_account_deletion.sql', 'sql/10_realtime.sql', 'sql/11_member_privacy.sql', 'sql/12_share_link_credit.sql']) {
    await apply({ sql: readFileSync(resolve(repo, file), 'utf8'), label: file + ' (re-run after 12)' });
  }
}

console.log('Security checks');
try {
  await db.exec(readFileSync(resolve(repo, 'sql/tests/security_checks.sql'), 'utf8'));
  console.error('security_checks.sql finished without its report — check the file.');
  process.exit(1);
} catch (err) {
  const msg = String(err.message);
  console.log(msg.replace(/^/gm, '  '));
  const passed = msg.startsWith('SECURITY CHECKS PASSED');
  process.exit(baseline ? 0 : passed ? 0 : 1);
}

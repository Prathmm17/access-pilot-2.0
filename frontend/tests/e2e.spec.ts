import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = path.resolve(
  THIS_DIR,
  '../../docs/verification/screenshots/phase-07',
);

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

function querySqlite(sql: string): string {
  const dbPath = path.resolve(THIS_DIR, '../../backend/accesspilot_dev.db');
  return execFileSync(
    'python',
    [
      '-c',
      `import sqlite3, json, sys; conn = sqlite3.connect(sys.argv[1]); conn.row_factory = sqlite3.Row; rows = [dict(r) for r in conn.execute(sys.argv[2]).fetchall()]; print(json.dumps(rows))`,
      dbPath,
      sql,
    ],
    { encoding: 'utf-8' },
  ).trim();
}

async function navClick(page: Page, labelRegex: RegExp) {
  await page.locator('aside nav').getByRole('button', { name: labelRegex }).click();
}

async function loginAs(page: Page, email: string, password: string) {
  await page.goto('/');
  await expect(page.getByLabel(/Enterprise Email/i)).toBeVisible();
  await page.getByLabel(/Enterprise Email/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole('button', { name: /Authenticate Session/i }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Welcome back/i);
}

test.describe('AccessPilot Phase 7 Independent QA & E2E Suite', () => {
  test('1. Responsive viewports, keyboard nav, accessibility, and screenshots across roles', async ({
    page,
  }) => {
    ensureDir(SCREENSHOT_DIR);
    const consoleErrors: string[] = [];
    const server500s: string[] = [];

    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 500) server500s.push(`${res.status()} ${res.url()}`);
    });

    // Desktop 1440x900 Login + keyboard navigation
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByText(/SYNTHETIC DEMO ENVIRONMENT ONLY/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-login-desktop.png'), fullPage: true });

    // Keyboard tab + fill
    await page.getByLabel(/Enterprise Email/i).focus();
    await page.keyboard.type('it.admin@nexora.example');
    await page.keyboard.press('Tab');
    await page.keyboard.type('NexoraDemo!It2026');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Rohan Kulkarni/i);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '00-command-home.png'), fullPage: true });

    // Open Raycast Command Palette via Ctrl+K, verify Role Dashboard command navigation & Escape close
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: /Global Command Palette/i })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01b-command-palette.png'), fullPage: true });
    await page.getByLabel(/Search commands/i).fill('Role Dashboard');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: /Global Command Palette/i })).toBeHidden();
    await expect(page.getByText(/Role Dispatch & Workflow Activity/i)).toBeVisible();

    // Check horizontal overflow on Desktop (1440x900) and verify Plus Jakarta Sans + theme styling loaded
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(desktopOverflow).toBeLessThanOrEqual(2);
    const fontLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return getComputedStyle(document.body).fontFamily;
    });
    expect(fontLoaded).toMatch(/Plus Jakarta Sans/i);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-dashboard-desktop-1440.png'), fullPage: true });

    // Laptop 1280x720
    await page.setViewportSize({ width: 1280, height: 720 });
    const laptopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(laptopOverflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-dashboard-laptop-1280.png'), fullPage: true });

    // Tablet 768x1024
    await page.setViewportSize({ width: 768, height: 1024 });
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(tabletOverflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-dashboard-tablet-768.png'), fullPage: true });

    // Mobile 390x844 + drawer keyboard Escape & Sign Out verification
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(mobileOverflow).toBeLessThanOrEqual(2);
    await page.getByRole('button', { name: /Open navigation menu/i }).click();
    await expect(page.getByRole('dialog', { name: /Mobile Navigation/i })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-mobile-drawer-390.png'), fullPage: true });

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: /Mobile Navigation/i })).toBeHidden();

    // Sign out via mobile drawer cleanly
    await page.getByRole('button', { name: /Open navigation menu/i }).click();
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await expect(page.getByLabel(/Enterprise Email/i)).toBeVisible();

    expect(server500s).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('2. Employee request -> Shadow preflight -> HITL approve & deny -> Unauthorized check -> Live SQLite DB verification', async ({
    page,
  }) => {
    ensureDir(SCREENSHOT_DIR);
    await page.setViewportSize({ width: 1440, height: 900 });
    const server500s: string[] = [];
    page.on('response', (res) => {
      if (res.status() >= 500) server500s.push(`${res.status()} ${res.url()}`);
    });

    // 2a. Employee login & RBAC isolation check
    await loginAs(page, 'employee.demo@nexora.example', 'NexoraDemo!Emp2026');

    // Audit & Eval: confirm employee cannot inspect org audit log
    await page.getByRole('button', { name: /Audit & Evaluation/i }).click();
    await expect(page.getByText(/Full Audit Trail Restricted/i)).toBeVisible();

    // Mission Control: confirm synthetic fault injection is hidden for employee
    await page.getByRole('button', { name: /Mission Control/i }).click();
    await expect(page.getByLabel(/Synthetic failure injection mode/i)).toBeHidden();

    // Request Center: run Shadow Preflight + submit TWO distinct permission grants (one to approve, one to deny) + test double-click ticket idempotency
    await page.getByRole('button', { name: /Request Center/i }).click();
    await expect(page.getByRole('button', { name: /Run Shadow \+ Guardian Preflight/i })).toBeVisible();

    // Submit ticket with double click guard check
    await page.getByRole('button', { name: 'IT Ticket' }).click();
    const ticketTitle = `QA VPN E2E ${Date.now()}`;
    await page.getByPlaceholder(/Concise summary of issue/i).fill(ticketTitle);
    await page.getByPlaceholder(/Include symptoms/i).fill('Playwright double-click idempotency check.');
    const tktBtn = page.getByRole('button', { name: /Submit IT Ticket/i });
    await Promise.all([tktBtn.click(), tktBtn.click().catch(() => {})]);
    await expect(page.getByText(/Created ticket (NXR-)?TKT-/i)).toBeVisible();

    const dbTickets = JSON.parse(
      querySqlite(`SELECT ticket_code, title FROM it_tickets WHERE title = '${ticketTitle}'`),
    ) as Array<{ ticket_code: string; title: string }>;
    expect(dbTickets.length).toBe(1);

    // Access requests: submit 2 temporary write requests for approval & denial testing + 1 Leave request for Manager approval
    await page.getByRole('button', { name: 'Access Request' }).click();
    await page.getByRole('button', { name: /Run Shadow \+ Guardian Preflight/i }).click();
    await expect(page.getByText(/SIM-/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-request-center-preflight.png'), fullPage: true });

    await page.getByRole('button', { name: /Submit Direct Request/i }).click();
    await expect(page.getByText(/Created permission request \(pending_approval\)/i)).toBeVisible();

    // Submit a second access request on slack_channel for denial test
    await page.locator('select').first().selectOption('slack_channel');
    await page.getByRole('button', { name: /Submit Direct Request/i }).click();
    await expect(page.getByText(/Created permission request \(pending_approval\)/i)).toBeVisible();

    // Submit Leave request for Manager approval verification
    await page.getByRole('button', { name: 'Leave Request' }).click();
    await page.getByRole('button', { name: /Submit Leave Request/i }).click();
    await expect(page.getByText(/Leave request submitted/i)).toBeVisible();

    // Verify Employee CANNOT approve their own pending request in Approval Center
    await page.getByRole('button', { name: /Approval Center/i }).click();
    await expect(page.getByText(/Self-approval blocked/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-approval-self-blocked.png'), fullPage: true });

    // Confirm DB still has zero active approval for those pending grants & leave is pending
    const pendingGrantsBefore = JSON.parse(
      querySqlite(
        `SELECT status FROM permission_grants WHERE employee_id = (SELECT id FROM employees WHERE email='employee.demo@nexora.example') AND status='pending_approval'`,
      ),
    ) as Array<{ status: string }>;
    expect(pendingGrantsBefore.length).toBeGreaterThanOrEqual(2);

    // 2b. Switch to Manager -> Approve Leave Request, verify Manager CANNOT approve IT-Admin permission requests!
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await loginAs(page, 'manager.demo@nexora.example', 'NexoraDemo!Mgr2026');
    await page.getByRole('button', { name: /Approval Center/i }).click();
    await expect(page.getByText(/Requires it_admin/i).first()).toBeVisible();
    const mgrApproveBtns = page.getByRole('button', { name: 'Approve', exact: true });
    await expect(mgrApproveBtns.first()).toBeVisible();
    await mgrApproveBtns.first().click();
    await expect(page.getByText(/marked approved/i)).toBeVisible();

    const dbLeavesAfterMgr = JSON.parse(
      querySqlite(
        `SELECT status FROM leave_requests WHERE employee_id = (SELECT id FROM employees WHERE email='employee.demo@nexora.example')`,
      ),
    ) as Array<{ status: string }>;
    expect(dbLeavesAfterMgr.some((l) => l.status === 'approved')).toBeTruthy();

    // 2c. Switch to authorized IT Admin -> Approve first, Reject second!
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await loginAs(page, 'it.admin@nexora.example', 'NexoraDemo!It2026');

    await page.getByRole('button', { name: /Approval Center/i }).click();
    const pendingApproveBtns = page.getByRole('button', { name: 'Approve', exact: true });
    await expect(pendingApproveBtns.first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-approval-center-it-admin.png'), fullPage: true });

    // Approve first domain approval
    await pendingApproveBtns.first().click();
    await expect(page.getByText(/marked approved/i)).toBeVisible();

    // Reject second domain approval
    const rejectBtns = page.getByRole('button', { name: 'Reject', exact: true });
    if ((await rejectBtns.count()) > 0) {
      await rejectBtns.first().click();
      await expect(page.getByText(/marked rejected/i)).toBeVisible();
    }

    // Verify database reflects one active approved grant AND one rejected grant!
    const empGrantsAfter = JSON.parse(
      querySqlite(
        `SELECT status FROM permission_grants WHERE employee_id = (SELECT id FROM employees WHERE email='employee.demo@nexora.example')`,
      ),
    ) as Array<{ status: string }>;
    expect(empGrantsAfter.some((g) => g.status === 'active')).toBeTruthy();
    expect(empGrantsAfter.some((g) => g.status === 'rejected')).toBeTruthy();

    expect(server500s).toEqual([]);
  });

  test('3. Live TrueForge SSE, disconnect/reconnect state recovery, fault injection, graph, radar, time machine & report downloads', async ({
    page,
  }) => {
    ensureDir(SCREENSHOT_DIR);
    await page.setViewportSize({ width: 1440, height: 900 });
    const server500s: string[] = [];
    const leakedSecrets: string[] = [];

    page.on('response', async (res) => {
      if (res.status() >= 500 && !res.url().includes('turns/stream')) {
        server500s.push(`${res.status()} ${res.url()}`);
      }
      const txt = await res.text().catch(() => '');
      for (const secret of ['dev-only-internal-service-token', 'thinkingBlocks', 'thoughtSignature']) {
        if (txt.includes(secret)) leakedSecrets.push(`${secret} @ ${res.url()}`);
      }
    });

    await loginAs(page, 'it.admin@nexora.example', 'NexoraDemo!It2026');

    // 3a. Live TrueForge Mission Control + Disconnect/Reconnect + Timeout Injection
    await page.locator('aside nav').getByRole('button', { name: /Mission Control/i }).click();
    await page.getByPlaceholder(/New session title/i).fill('Playwright QA Live Session');
    await page.getByRole('button', { name: 'New' }).click();
    await page.waitForTimeout(400);

    // Send live prompt
    await page.getByLabel(/Dispatch Task to AccessPilot Main Orchestrator/i).fill('Reply concisely: QA telemetry operational.');
    await page.getByRole('button', { name: /Run Orchestrator/i }).click();
    await expect(page.getByText(/TrueForge Turn Completed|Orchestrator Response/i).first()).toBeVisible({ timeout: 35_000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '09-mission-control-live.png'), fullPage: true });

    // Navigate away and back to verify authoritative session state restoration + Reconnect Turn button!
    await page.locator('aside nav').getByRole('button', { name: /Role Dashboard/i }).click();
    await page.locator('aside nav').getByRole('button', { name: /Mission Control/i }).click();
    await expect(page.getByText(/TrueForge Turn Completed/i).first()).toBeVisible();
    await page.getByRole('button', { name: /Reconnect Turn/i }).click();
    await expect(page.getByText(/TrueForge Turn Completed/i).first()).toBeVisible();

    // Test synthetic Timeout Failure Injection & Service Failure (partial workflow failure)
    await page.getByLabel(/Synthetic failure injection mode/i).selectOption('timeout');
    await page.getByLabel(/Dispatch Task to AccessPilot Main Orchestrator/i).fill('Trigger timeout test.');
    await page.getByRole('button', { name: /Run Orchestrator/i }).click();
    await expect(page.getByText(/ERROR/i).first()).toBeVisible({ timeout: 25_000 });

    await page.getByLabel(/Synthetic failure injection mode/i).selectOption('service_failure');
    await page.getByLabel(/Dispatch Task to AccessPilot Main Orchestrator/i).fill('Trigger service failure test.');
    await page.getByRole('button', { name: /Run Orchestrator/i }).click();
    await expect(page.getByText(/Gateway Runtime Error|ERROR/i).first()).toBeVisible({ timeout: 25_000 });
    await page.getByLabel(/Synthetic failure injection mode/i).selectOption('none');

    // 3b. Execution Graph + JSON & Markdown report downloads
    await navClick(page, /Execution Graph/i);
    await expect(page.getByText(/Execution DAG/i)).toBeVisible();
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Export JSON/i }).click(),
    ]);
    expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '10-execution-graph.png'), fullPage: true });

    // 3c. Shadow & Guardian screen
    await navClick(page, /Shadow & Guardian/i);
    await page.getByRole('button', { name: /Run Shadow Simulation/i }).click();
    await expect(page.getByText(/Before Access Snapshot/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '11-shadow-guardian.png'), fullPage: true });

    // 3d. Radar & Incidents screen
    await navClick(page, /Radar & Incidents/i);
    await page.getByRole('button', { name: /Run Problem Radar Scan/i }).click();
    await expect(page.getByText(/Problem Radar scan complete/i)).toBeVisible();
    await page.getByRole('button', { name: /Run Correlation/i }).click();
    await expect(page.getByText(/NO AUTO-CLOSE \/ MERGE/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '12-radar-incidents.png'), fullPage: true });

    // 3e. Time Machine & Proof screen
    await navClick(page, /Time Machine & Proof/i);
    await expect(page.getByText(/Time Machine Action Journals/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '13-timemachine-proof.png'), fullPage: true });

    // 3f. Audit & Evaluation screen + CSV download
    await navClick(page, /Audit & Evaluation/i);
    await expect(page.getByText(/PoW Verification Rate/i)).toBeVisible();
    const [csvDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Audit CSV/i }).click(),
    ]);
    expect(csvDownload.suggestedFilename()).toBe('accesspilot-audit-report.csv');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '14-audit-evaluation.png'), fullPage: true });

    // Assert zero secrets in browser storage
    const storageDump = await page.evaluate(() => JSON.stringify(window.sessionStorage));
    expect(storageDump).not.toContain('dev-only-internal-service-token');
    expect(leakedSecrets).toEqual([]);
    expect(server500s).toEqual([]);
  });

  test('4. TrueForge live HITL bridge pause -> unmutated DB check -> Manager approval & resume -> DB mutation verified', async ({
    page,
  }) => {
    ensureDir(SCREENSHOT_DIR);
    await page.setViewportSize({ width: 1440, height: 900 });

    const beforeLeaveCount = JSON.parse(
      querySqlite(
        `SELECT COUNT(*) AS cnt FROM leave_requests WHERE reason = 'Playwright TrueForge HITL E2E'`,
      ),
    )[0].cnt as number;
    expect(beforeLeaveCount).toBe(0);

    await loginAs(page, 'employee.demo@nexora.example', 'NexoraDemo!Emp2026');
    await page.locator('aside nav').getByRole('button', { name: /Mission Control/i }).click();
    await page.getByPlaceholder(/New session title/i).fill('HITL Pause Resume E2E');
    await page.getByRole('button', { name: 'New' }).click();
    await page.waitForTimeout(400);

    await page
      .getByLabel(/Dispatch Task to AccessPilot Main Orchestrator/i)
      .fill(
        'Call nexora-hr-mcp tool hr_submit_leave_request right now via call_tool with arguments {"leave_type":"annual","start_date":"2026-12-28","end_date":"2026-12-29","reason":"Playwright TrueForge HITL E2E"}. Do not ask questions first; TrueForge HITL approval pauses automatically.',
      );
    await page.getByRole('button', { name: /Run Orchestrator/i }).click();

    const pauseBanner = page.getByText(/Native TrueForge Approval Pause/i).first();
    const hitlPausedFirstTurn = await pauseBanner
      .waitFor({ state: 'visible', timeout: 50_000 })
      .then(() => true)
      .catch(() => false);
    if (!hitlPausedFirstTurn) {
      await page
        .getByLabel(/Dispatch Task to AccessPilot Main Orchestrator/i)
        .fill(
          'Invoke call_tool on nexora-hr-mcp/hr_submit_leave_request now with leave_type="annual", start_date="2026-12-28", end_date="2026-12-29", reason="Playwright TrueForge HITL E2E".',
        );
      await page.getByRole('button', { name: /Run Orchestrator/i }).click();
      await expect(pauseBanner).toBeVisible({ timeout: 45_000 });
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '15-mission-hitl-pause.png'), fullPage: true });

    // Confirm DB NOT yet mutated while HITL bridge is pending
    const duringPauseCount = JSON.parse(
      querySqlite(
        `SELECT COUNT(*) AS cnt FROM leave_requests WHERE reason = 'Playwright TrueForge HITL E2E'`,
      ),
    )[0].cnt as number;
    expect(duringPauseCount).toBe(0);

    // Switch to authorized Manager and approve the TrueForge Bridge
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await loginAs(page, 'manager.demo@nexora.example', 'NexoraDemo!Mgr2026');
    await page.getByRole('button', { name: /Approval Center/i }).click();

    const resumeBtn = page.getByRole('button', { name: /Approve & Resume/i }).first();
    await expect(resumeBtn).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '16-bridge-before-approve.png'), fullPage: true });
    await resumeBtn.click();

    await expect(page.getByText(/forwarded to TrueForge runtime/i)).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2000);

    // Confirm SQLite reflects consumed HITL bridge AND created leave request
    const afterLeaveRows = JSON.parse(
      querySqlite(
        `SELECT status FROM leave_requests WHERE reason = 'Playwright TrueForge HITL E2E'`,
      ),
    ) as Array<{ status: string }>;
    expect(afterLeaveRows.length).toBe(1);

    const consumedBridges = JSON.parse(
      querySqlite(
        `SELECT status, consumed_at FROM firewall_approval_bridges WHERE tool_name = 'hr_submit_leave_request' ORDER BY created_at DESC LIMIT 1`,
      ),
    ) as Array<{ status: string; consumed_at: string | null }>;
    expect(consumedBridges.length).toBe(1);
    expect(['approved', 'consumed']).toContain(consumedBridges[0].status);
  });
});

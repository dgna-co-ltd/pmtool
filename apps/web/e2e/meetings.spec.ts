import { test, expect, type Page } from '@playwright/test';
import { makeOrg, makeProject, makeUser, registerUser, createOrganization, createProject } from './helpers';

/** "YYYY-MM-DD" for tomorrow in the browser's own timezone. */
async function tomorrow(page: Page): Promise<string> {
  return page.evaluate(() => {
    const d = new Date(Date.now() + 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test('a weekly project meeting: invite, answer, minutes, action items, delete the rest of the series', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const owner = makeUser('meetowner');
  await registerUser(page, owner);
  const org = makeOrg('meet');
  await createOrganization(page, org);
  const project = makeProject('MTG');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);

  // A colleague joins the organization as a plain member.
  const memberCtx = await browser.newContext();
  const memberPage = await memberCtx.newPage();
  const member = makeUser('meetmember');
  await registerUser(memberPage, member);
  await page.goto(`/vi/${org.slug}/settings`);
  await page.getByLabel('Email').fill(member.email);
  await page.getByLabel('Vai trò').selectOption('MEMBER');
  await page.getByRole('button', { name: 'Gửi lời mời' }).click();
  const token = (await page.getByText(/\/invite\/accept\?token=/).textContent())?.split('token=')[1]?.trim();
  await memberPage.goto(`/vi/invite/accept?token=${token}`);
  await memberPage.getByRole('button', { name: 'Chấp nhận lời mời' }).click();
  await memberPage.waitForURL(new RegExp(`${org.slug}/dashboard`), { timeout: 15_000 });

  // Schedule from the project's Meetings tab: the project is preselected.
  await page.goto(`/vi/${org.slug}/projects/${project.key}/meetings`);
  await page.getByRole('button', { name: '+ Lên lịch họp' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tiêu đề').fill('Giao ban dự án');
  await dialog.getByLabel('Ngày').fill(await tomorrow(page));
  await dialog.getByLabel('Bắt đầu').fill('09:00');
  await dialog.getByRole('button', { name: '30 phút' }).click();
  await expect(dialog.getByLabel('Kết thúc')).toHaveValue('09:30');
  await expect(dialog.getByLabel('Dự án')).toBeDisabled();
  await dialog.getByLabel('Lặp lại').selectOption({ label: 'Hàng tuần, 4 buổi' });
  await dialog.getByLabel('Địa điểm').fill('Phòng họp tầng 3');
  await dialog.getByRole('checkbox', { name: new RegExp(member.fullName) }).check();
  await dialog.getByRole('button', { name: 'Lên lịch', exact: true }).click();

  // Lands on the meeting page.
  await expect(page.getByRole('heading', { name: 'Giao ban dự án' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText('09:00–09:30')).toBeVisible();
  await expect(page.getByText('Phòng họp tầng 3')).toBeVisible();
  await expect(page.locator('li', { hasText: member.fullName }).getByText('Chưa trả lời')).toBeVisible();

  // Minutes save themselves and survive a reload.
  const minutes = page.getByLabel('Biên bản họp');
  await minutes.fill('Chốt phạm vi giai đoạn 1.');
  await page.getByRole('heading', { name: 'Giao ban dự án' }).click();
  await expect(page.getByText('✓ Đã lưu')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Biên bản họp')).toHaveValue('Chốt phạm vi giai đoạn 1.');

  // Action items become tasks of the project.
  const addItem = page.getByRole('textbox', { name: 'Thêm việc cần làm… (Enter)' });
  await addItem.fill('Gửi biên bản cho khách hàng');
  await addItem.press('Enter');
  await expect(page.getByRole('link', { name: /Gửi biên bản cho khách hàng/ })).toBeVisible();
  await expect(page.getByText('Việc cần làm sau họp (1)')).toBeVisible();
  await page.goto(`/vi/${org.slug}/projects/${project.key}/tasks`);
  await expect(page.getByText('Gửi biên bản cho khách hàng')).toBeVisible();

  // The invitee sees it in their own meetings, flagged as needing an answer, and accepts.
  await memberPage.goto(`/vi/${org.slug}/meetings`);
  const firstRow = memberPage.getByRole('link', { name: /Giao ban dự án/ }).first();
  await expect(firstRow).toBeVisible();
  await expect(firstRow.getByText('Cần trả lời')).toBeVisible();
  await expect(memberPage.getByRole('link', { name: /Giao ban dự án/ })).toHaveCount(4);
  await firstRow.click();
  await memberPage.getByRole('button', { name: 'Tham gia', exact: true }).click();
  await expect(memberPage.getByRole('button', { name: 'Tham gia', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // A member who is only invited can't delete the organizer's meeting.
  await expect(memberPage.getByRole('button', { name: 'Xoá' })).toHaveCount(0);
  await memberCtx.close();

  // The organizer sees the answer, then deletes this meeting and the rest of the series.
  await page.goto(`/vi/${org.slug}/projects/${project.key}/meetings`);
  await page
    .getByRole('link', { name: /Giao ban dự án/ })
    .first()
    .click();
  await expect(page.locator('li', { hasText: member.fullName }).getByText('Tham gia')).toBeVisible();
  await page.getByRole('button', { name: 'Xoá' }).click();
  await page.getByRole('radio', { name: 'Tất cả 4 cuộc họp trong chuỗi' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Xoá' }).click();
  await page.waitForURL(new RegExp(`projects/${project.key}/meetings$`));
  await expect(page.getByText('Chưa có cuộc họp nào sắp tới.')).toBeVisible();
});

test('an organization-wide meeting on a phone: readable without sideways scrolling, marked as held', async ({
  page,
}) => {
  const owner = makeUser('meetphone');
  await registerUser(page, owner);
  const org = makeOrg('meetphone');
  await createOrganization(page, org);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(`/vi/${org.slug}/meetings`);
  await page.getByRole('button', { name: '+ Lên lịch họp' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tiêu đề').fill('Họp toàn công ty với một tiêu đề khá dài để kiểm tra xuống dòng');
  await dialog.getByLabel('Ngày').fill(await tomorrow(page));
  await dialog.getByLabel('Bắt đầu').fill('14:00');
  await dialog.getByLabel('Link họp trực tuyến').fill('https://meet.google.com/abc-defg-hij');
  await dialog.getByRole('button', { name: 'Lên lịch', exact: true }).click();

  await expect(page.getByRole('heading', { name: /Họp toàn công ty/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText('Toàn tổ chức')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Vào họp' })).toHaveAttribute('href', /meet\.google\.com/);
  await expect(page.getByText(/Chỉ cuộc họp của một dự án mới tạo được việc cần làm/)).toBeVisible();
  await noHorizontalOverflow(page);

  await page.getByRole('button', { name: '✓ Đã họp xong' }).click();
  await expect(page.getByText('Đã họp', { exact: true })).toBeVisible();

  await page.goto(`/vi/${org.slug}/meetings`);
  await expect(page.getByRole('link', { name: /Họp toàn công ty/ })).toBeVisible();
  await noHorizontalOverflow(page);
});

test('week and month calendars: click a slot to schedule, come back to the same view, remembered on the device', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const owner = makeUser('meetcal');
  await registerUser(page, owner);
  const org = makeOrg('meetcal');
  await createOrganization(page, org);
  const todayKey = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  await page.goto(`/vi/${org.slug}/meetings`);
  await page.getByRole('tab', { name: 'Tuần' }).click();
  await expect(page).toHaveURL(/view=week/);

  // Clicking 10:00 today in the week grid (07:00 is the top, 48px an hour) opens the form at that time.
  await page.locator(`[data-day="${todayKey}"]`).click({ position: { x: 10, y: 3 * 48 + 5 } });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Ngày')).toHaveValue(todayKey);
  await expect(dialog.getByLabel('Bắt đầu')).toHaveValue('10:00');
  await dialog.getByLabel('Tiêu đề').fill('Họp kế hoạch quý');
  await dialog.getByRole('button', { name: 'Lên lịch', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Họp kế hoạch quý' })).toBeVisible({
    timeout: 15_000,
  });

  // The browser's Back lands on the same week view, with the meeting in the grid…
  await page.goBack();
  await expect(page).toHaveURL(/view=week/);
  await expect(page.getByRole('link', { name: /Họp kế hoạch quý/ })).toBeVisible();
  // …and so does the meeting page's own back link (the view is remembered on this device).
  await page.getByRole('link', { name: /Họp kế hoạch quý/ }).click();
  await page.getByRole('link', { name: '← Lịch họp' }).click();
  await expect(page).toHaveURL(/view=week/);

  // Month view: the meeting shows in today's cell and in the selected-day list.
  await page.getByRole('tab', { name: 'Tháng' }).click();
  await expect(page).toHaveURL(/view=month/);
  await expect(
    page.getByRole('gridcell', { selected: true }).getByRole('link', { name: /Họp kế hoạch quý/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Tháng sau' }).click();
  await expect(page.getByText('Không có cuộc họp.')).toBeVisible();
  await page.getByRole('button', { name: 'Hôm nay' }).click();
  await expect(page.getByRole('link', { name: /Họp kế hoạch quý/ })).toHaveCount(2);

  // Opening Meetings again without a view in the link reopens the month view.
  await page.goto(`/vi/${org.slug}/meetings`);
  await expect(page.getByRole('tab', { name: 'Tháng' })).toHaveAttribute('aria-selected', 'true');

  // Phones: no sideways scrolling in either calendar.
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await page.getByRole('tab', { name: 'Tuần' }).click();
  await expect(page.getByRole('link', { name: /Họp kế hoạch quý/ })).toBeVisible();
  await noHorizontalOverflow(page);
});

test('editing a weekly series like Google Calendar: this and following, how often it repeats, all of them', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const owner = makeUser('meetseries');
  await registerUser(page, owner);
  const org = makeOrg('meetseries');
  await createOrganization(page, org);

  await page.goto(`/vi/${org.slug}/meetings`);
  await page.getByRole('button', { name: '+ Lên lịch họp' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tiêu đề').fill('Họp sprint');
  await dialog.getByLabel('Ngày').fill(await tomorrow(page));
  await dialog.getByLabel('Bắt đầu').fill('09:00');
  await dialog.getByLabel('Lặp lại').selectOption({ label: 'Hàng tuần, 4 buổi' });
  await dialog.getByRole('button', { name: 'Lên lịch', exact: true }).click();
  await expect(page.getByText('↻ Hàng tuần · buổi 1/4')).toBeVisible({ timeout: 15_000 });

  // Second meeting: new title and time for it and the later ones — they split off into their own series.
  await page.goto(`/vi/${org.slug}/meetings`);
  await page
    .getByRole('link', { name: /Họp sprint/ })
    .nth(1)
    .click();
  await expect(page.getByText('↻ Hàng tuần · buổi 2/4')).toBeVisible();
  await page.getByRole('button', { name: 'Sửa', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tiêu đề').fill('Họp sprint (giờ mới)');
  await dialog.getByLabel('Bắt đầu').fill('10:00');
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(dialog.getByRole('radio')).toHaveCount(3);
  await dialog.getByRole('radio', { name: 'Cuộc họp này và 2 buổi sau' }).check();
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('heading', { name: 'Họp sprint (giờ mới)' })).toBeVisible();
  await expect(page.getByText('↻ Hàng tuần · buổi 1/3')).toBeVisible();
  await expect(page.getByText(/10:00–11:00/)).toBeVisible();

  await page.goto(`/vi/${org.slug}/meetings`);
  await expect(page.getByRole('link', { name: /Họp sprint \(giờ mới\)/ })).toHaveCount(3);
  await expect(page.getByRole('link', { name: /Họp sprint/ })).toHaveCount(4);

  // Repeat it 5 times from here: only "this and following" is offered.
  await page
    .getByRole('link', { name: /Họp sprint \(giờ mới\)/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Sửa', exact: true }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Lặp lại')).toHaveValue('2');
  await dialog.getByLabel('Lặp lại').selectOption({ label: 'Hàng tuần, 4 buổi' });
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(dialog.getByRole('radio')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByText('↻ Hàng tuần · buổi 1/4')).toBeVisible();

  // A place for all of them.
  await page.getByRole('button', { name: 'Sửa', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Địa điểm').fill('Phòng Sprint');
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
  await dialog.getByRole('radio', { name: 'Tất cả 4 cuộc họp trong chuỗi' }).check();
  await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByText('Phòng Sprint')).toBeVisible();
  await page.goto(`/vi/${org.slug}/meetings`);
  await page
    .getByRole('link', { name: /Họp sprint \(giờ mới\)/ })
    .last()
    .click();
  await expect(page.getByText('↻ Hàng tuần · buổi 4/4')).toBeVisible();
  await expect(page.getByText('Phòng Sprint')).toBeVisible();

  // Delete the whole series from its last meeting; the first meeting (on its own now) stays.
  await page.getByRole('button', { name: 'Xoá' }).click();
  await page.getByRole('radio', { name: 'Tất cả 4 cuộc họp trong chuỗi' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Xoá' }).click();
  await page.waitForURL(new RegExp(`${org.slug}/meetings$`));
  await expect(page.getByRole('link', { name: /Họp sprint/ })).toHaveCount(1);
  await page.getByRole('link', { name: /Họp sprint/ }).click();
  await expect(page.getByText(/Hàng tuần/)).toHaveCount(0);
});

test("a project's meeting notes gather the minutes of past meetings, edit the same minutes and link to the calendar", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const owner = makeUser('notes');
  await registerUser(page, owner);
  const org = makeOrg('notes');
  await createOrganization(page, org);
  const project = makeProject('NOTE');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);
  const dayOffset = (days: number) =>
    page.evaluate((n) => {
      const d = new Date(Date.now() + n * 86_400_000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }, days);

  // Two meetings that already took place and one still to come, made from the notes page.
  for (const [title, day] of [
    ['Họp khởi động', -3],
    ['Họp tiến độ tuần', -1],
    ['Họp tuần sau', 7],
  ] as const) {
    await page.goto(`/vi/${org.slug}/projects/${project.key}/meeting-notes`);
    await page.getByRole('button', { name: '+ Cuộc họp mới' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Tiêu đề').fill(title);
    await dialog.getByLabel('Ngày').fill(await dayOffset(day));
    await dialog.getByLabel('Bắt đầu').fill('09:00');
    await dialog.getByRole('button', { name: 'Lên lịch', exact: true }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 15_000 });
  }

  // The tab under the project's schedule lists only the past meetings, newest first, both without minutes.
  await page.goto(`/vi/${org.slug}/projects/${project.key}/meetings`);
  await page
    .getByRole('link', { name: /Ghi chú họp/ })
    .first()
    .click();
  await page.waitForURL(/meeting-notes/);
  const entries = page.getByRole('article');
  await expect(entries).toHaveCount(2);
  await expect(entries.nth(0)).toHaveAccessibleName('Họp tiến độ tuần');
  await expect(entries.nth(1)).toHaveAccessibleName('Họp khởi động');
  await expect(page.getByRole('tab', { name: 'Chưa có biên bản (2)' })).toBeVisible();

  // Writing minutes here saves them on the meeting itself.
  const kickoff = page.getByRole('article', { name: 'Họp khởi động' });
  await kickoff.getByLabel('Biên bản họp').fill('Chốt phạm vi và ngân sách giai đoạn 1.');
  await kickoff.getByLabel('Biên bản họp').blur();
  await expect(kickoff.getByText('✓ Đã lưu')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Đã có biên bản (1)' })).toBeVisible();

  // Search ignores accents; the filter hides the one still missing minutes.
  await page.getByLabel('Tìm trong ghi chú…').fill('ngan sach');
  await expect(entries).toHaveCount(1);
  await page.getByLabel('Tìm trong ghi chú…').fill('');
  await page.getByRole('tab', { name: /^Chưa có biên bản/ }).click();
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toHaveAccessibleName('Họp tiến độ tuần');
  await page.getByRole('tab', { name: /^Tất cả/ }).click();

  // The meeting shows the same minutes and links back to the notes.
  await kickoff.getByRole('link', { name: 'Họp khởi động' }).click();
  await expect(page.getByRole('heading', { name: 'Họp khởi động' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(page.getByLabel('Biên bản họp')).toHaveValue('Chốt phạm vi và ngân sách giai đoạn 1.');
  await page.getByRole('link', { name: `Tất cả ghi chú họp của ${project.key} →` }).click();
  await page.waitForURL(/meeting-notes/);

  // "Xem trên lịch" opens the project's calendar on that meeting's week.
  await page.getByRole('article', { name: 'Họp tiến độ tuần' }).getByRole('link', { name: 'Xem trên lịch' }).click();
  await page.waitForURL(/meetings\?view=week&date=/);
  await expect(page.getByText('Họp tiến độ tuần').first()).toBeVisible();
});

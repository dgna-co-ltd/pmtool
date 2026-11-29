import { test, expect } from '@playwright/test';
import { makeUser, makeOrg, makeProject, registerUser, createOrganization, createProject, addTask, openTaskOptions } from './helpers';

test('filter the task list, change status inline, then edit title, dates and comment on the detail page', async ({ page }) => {
  const user = makeUser('taskux');
  await registerUser(page, user);
  const org = makeOrg('taskux');
  await createOrganization(page, org);
  const project = makeProject('TU');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);

  for (const title of ['Thiết kế logo', 'Viết báo cáo']) {
    await addTask(page, title);
    await expect(page.getByRole('link', { name: title })).toBeVisible();
  }

  // Search ignores diacritics and reports the match count.
  // Search and filters live behind Options, closed by default.
  await expect(page.getByPlaceholder('Tìm theo tên hoặc mã…')).toHaveCount(0);
  await openTaskOptions(page);
  await page.getByPlaceholder('Tìm theo tên hoặc mã…').fill('thiet ke');
  await expect(page.getByRole('link', { name: 'Thiết kế logo' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Viết báo cáo' })).toHaveCount(0);
  await expect(page.getByText('1/2 công việc')).toBeVisible();
  await page.getByRole('button', { name: 'Xoá bộ lọc' }).click();
  await expect(page.getByRole('link', { name: 'Viết báo cáo' })).toBeVisible();

  // Status changes right on the row, and the status filter then finds it.
  await page.getByRole('combobox', { name: `Trạng thái ${project.key}-1` }).selectOption('IN_PROGRESS');
  await page.getByLabel('Lọc theo trạng thái').selectOption('IN_PROGRESS');
  await expect(page.getByRole('link', { name: 'Thiết kế logo' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Viết báo cáo' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Xoá bộ lọc' }).click();

  await page.getByRole('link', { name: 'Thiết kế logo' }).click();
  await page.waitForURL(/\/tasks\/.+/);

  // Title is editable in place.
  await page.getByRole('heading', { name: 'Thiết kế logo' }).getByRole('button').click();
  await page.getByLabel('Bấm để sửa tiêu đề').fill('Thiết kế logo mới');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Thiết kế logo mới' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();

  // Dates: a milestone needs a due date first; then its start locks to it.
  const milestone = page.getByLabel('Là mốc quan trọng');
  await expect(milestone).toBeDisabled();
  await page.getByLabel('Đến hạn').fill('2030-05-20');
  await expect(milestone).toBeEnabled();
  await page.getByLabel('Bắt đầu').fill('2030-05-25');
  await expect(page.getByText('Ngày bắt đầu phải trước hoặc bằng ngày đến hạn.')).toBeVisible();
  await page.getByLabel('Bắt đầu').fill('2030-05-10');
  await expect(page.getByText('Ngày bắt đầu phải trước hoặc bằng ngày đến hạn.')).toHaveCount(0);
  await milestone.click();
  await expect(milestone).toBeChecked();
  await expect(page.getByLabel('Bắt đầu')).toBeDisabled();
  await expect(page.getByLabel('Bắt đầu')).toHaveValue('2030-05-20');

  // Ctrl+Enter sends a comment, shown as relative time.
  await page.getByPlaceholder('Viết bình luận...').fill('Đã xong bản đầu');
  await page.getByPlaceholder('Viết bình luận...').press('Control+Enter');
  await expect(page.getByText('Đã xong bản đầu')).toBeVisible();
  await expect(page.locator('time').first()).toContainText(/giây|bây giờ|phút/);
});

test('group the list by status, step between tasks with j/k, and see the change in the task history', async ({ page }) => {
  const user = makeUser('taskux2');
  await registerUser(page, user);
  const org = makeOrg('taskux2');
  await createOrganization(page, org);
  const project = makeProject('TW');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);

  for (const title of ['Việc A', 'Việc B', 'Việc C']) {
    await addTask(page, title);
    await expect(page.getByRole('link', { name: title })).toBeVisible();
  }

  await page.getByRole('combobox', { name: `Trạng thái ${project.key}-2` }).selectOption('IN_PROGRESS');
  await openTaskOptions(page);
  await page.getByLabel('Nhóm').selectOption('STATUS');
  await expect(page.getByRole('heading', { name: /Đang làm · 1/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Cần làm · 2/ })).toBeVisible();
  await page.getByLabel('Nhóm').selectOption('NONE');

  // Detail: j moves to the next task in list order, k back.
  await page.getByRole('link', { name: 'Việc A' }).click();
  await page.waitForURL(/\/tasks\/.+/);
  await expect(page.getByRole('heading', { name: 'Việc A' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Công việc sau: .*Việc B/ })).toBeVisible();
  await page.keyboard.press('j');
  await expect(page.getByRole('heading', { name: 'Việc B' })).toBeVisible();
  await page.keyboard.press('k');
  await expect(page.getByRole('heading', { name: 'Việc A' })).toBeVisible();

  // The status change shows up in the history with its before/after.
  await expect(page.getByText('đã tạo công việc')).toBeVisible();
  await page.locator('main select').first().selectOption('DONE');
  await expect(page.getByText('Trạng thái: Cần làm → Hoàn thành')).toBeVisible();
});

test('quick CRUD from the list: type-Enter to add, tick done, rename and delete in the row', async ({ page }) => {
  const user = makeUser('taskux3');
  await registerUser(page, user);
  const org = makeOrg('taskux3');
  await createOrganization(page, org);
  const project = makeProject('TQ');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);

  // "n" focuses the add box; it stays focused and empty after each Enter, so a list can be typed out.
  await page.locator('body').click();
  await page.keyboard.press('n');
  const box = page.getByRole('textbox', { name: /^Thêm công việc…/ });
  await expect(box).toBeFocused();
  for (const title of ['Việc một', 'Việc hai', 'Việc ba']) {
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    await expect(box).toHaveValue('');
  }
  for (const title of ['Việc một', 'Việc hai', 'Việc ba']) {
    await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  }
  await expect(box).toBeFocused();

  // One click marks it done (and back).
  const done = page.getByRole('checkbox', { name: `Đánh dấu đã xong — ${project.key}-1` });
  await done.click();
  await expect(page.getByRole('checkbox', { name: `Đánh dấu chưa xong — ${project.key}-1` })).toBeChecked();
  await expect(page.getByRole('combobox', { name: `Trạng thái ${project.key}-1` })).toHaveValue('DONE');

  // Rename in place: Enter saves, Escape abandons.
  await page.getByRole('button', { name: `Đổi tên (hoặc nhấp đúp vào tên) — ${project.key}-2` }).click();
  const title = page.getByRole('textbox', { name: `Bấm để sửa tiêu đề — ${project.key}-2` });
  await title.fill('Việc hai (đã sửa)');
  await title.press('Enter');
  await expect(page.getByRole('link', { name: 'Việc hai (đã sửa)', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Việc ba', exact: true }).dblclick();
  const third = page.getByRole('textbox', { name: `Bấm để sửa tiêu đề — ${project.key}-3` });
  await third.fill('Không lưu cái này');
  await third.press('Escape');
  await expect(page.getByRole('link', { name: 'Việc ba', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Việc ba', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Việc hai (đã sửa)', exact: true })).toBeVisible();

  // A subtask from the row, then delete the parent: the confirmation counts what goes with it.
  await page.getByRole('button', { name: `Thêm công việc con — ${project.key}-3` }).click();
  const sub = page.getByRole('textbox', { name: /^Thêm công việc con cho/ });
  await sub.fill('Việc con');
  await sub.press('Enter');
  await expect(page.getByRole('link', { name: 'Việc con', exact: true })).toBeVisible();
  await sub.press('Escape');
  await expect(sub).toHaveCount(0);

  await page.getByRole('button', { name: `Xoá — ${project.key}-3` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Kèm 1 công việc con');
  await dialog.getByRole('button', { name: 'Xoá công việc' }).click();
  await expect(page.getByRole('link', { name: 'Việc ba', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Việc con', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Việc hai (đã sửa)', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Việc ba', exact: true })).toHaveCount(0);
});

test('the list row edits deadline, % complete and assignee in place, and shows no priority', async ({ page }) => {
  const user = makeUser('taskux4');
  await registerUser(page, user);
  const org = makeOrg('taskux4');
  await createOrganization(page, org);
  const project = makeProject('TR');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);
  await addTask(page, 'Việc có hạn');
  const row = page.getByTestId(`task-row-${project.key}-1`);
  await expect(row).toBeVisible();
  await expect(row.getByText('Trung bình')).toHaveCount(0);

  await row.getByLabel(`Đến hạn — ${project.key}-1`).fill('2020-01-15');
  await expect(row.getByLabel(`Đến hạn — ${project.key}-1`)).toHaveClass(/text-danger/);
  const pct = row.getByLabel(`% — ${project.key}-1`);
  await pct.fill('40');
  await pct.blur();
  await row.getByRole('button', { name: 'Chọn người phụ trách' }).click();
  await page.getByRole('menuitem', { name: user.fullName }).click();
  await expect(row.getByRole('button', { name: 'Đổi người phụ trách' })).toBeVisible();

  await page.reload();
  await expect(row.getByLabel(`Đến hạn — ${project.key}-1`)).toHaveValue('2020-01-15');
  await expect(row.getByLabel(`% — ${project.key}-1`)).toHaveValue('40');
  await expect(row.getByRole('button', { name: 'Đổi người phụ trách' })).toBeVisible();
});

test('on a phone the list fits the screen and row actions sit in a ⋯ menu', async ({ page }) => {
  const user = makeUser('taskux5');
  await registerUser(page, user);
  const org = makeOrg('taskux5');
  await createOrganization(page, org);
  const project = makeProject('TP');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);
  await page.setViewportSize({ width: 390, height: 844 });
  await addTask(page, 'Một tiêu đề công việc khá dài để thử xuống dòng trên điện thoại');
  await addTask(page, 'Việc ngắn');
  await expect(page.getByRole('link', { name: 'Việc ngắn', exact: true })).toBeVisible();

  // Nothing pokes out sideways.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // The hover icons are replaced by one menu.
  await expect(page.getByRole('button', { name: `Xoá — ${project.key}-2` })).toBeHidden();
  await page.getByRole('button', { name: `Thao tác khác — ${project.key}-2` }).click();
  await page.getByRole('menuitem', { name: /^Đổi tên/ }).click();
  const title = page.getByRole('textbox', { name: `Bấm để sửa tiêu đề — ${project.key}-2` });
  await title.fill('Việc ngắn gọn');
  await title.press('Enter');
  await expect(page.getByRole('link', { name: 'Việc ngắn gọn', exact: true })).toBeVisible();

  await page.getByRole('button', { name: `Thao tác khác — ${project.key}-2` }).click();
  await page.getByRole('menuitem', { name: 'Xoá' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xoá công việc' }).click();
  await expect(page.getByRole('link', { name: 'Việc ngắn gọn', exact: true })).toHaveCount(0);

  // The Options toggle is remembered across reloads.
  await openTaskOptions(page);
  await expect(page.getByPlaceholder('Tìm theo tên hoặc mã…')).toBeVisible();
  await page.reload();
  await expect(page.getByPlaceholder('Tìm theo tên hoặc mã…')).toBeVisible();
});

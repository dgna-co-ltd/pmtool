import { test, expect, type Page } from '@playwright/test';
import { makeOrg, makeUser, registerUser, createOrganization } from './helpers';

async function addDepartment(page: Page, orgSlug: string, name: string) {
  await page.goto(`/vi/${orgSlug}/people/departments`);
  await page.getByRole('button', { name: 'Thêm phòng ban' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên phòng ban').fill(name);
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await expect(dialog).toBeHidden();
}

async function addEmployee(
  page: Page,
  orgSlug: string,
  fill: (dialog: ReturnType<Page['getByRole']>) => Promise<void>,
) {
  await page.goto(`/vi/${orgSlug}/people/employees`);
  await page.getByRole('button', { name: 'Thêm nhân sự' }).click();
  const dialog = page.getByRole('dialog');
  await fill(dialog);
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await page.waitForURL(/people\/employees\/[^/]+$/, { timeout: 15_000 });
}

test('one person in two departments: secondary position on the record, the chart, the lists and the reporting line', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const owner = makeUser('hrpos');
  await registerUser(page, owner);
  const org = makeOrg('hrpos');
  await createOrganization(page, org);

  await addDepartment(page, org.slug, 'Kỹ thuật');
  await addDepartment(page, org.slug, 'Nghiên cứu');

  await addEmployee(page, org.slug, async (dialog) => {
    await dialog.getByLabel('Họ và tên').fill('Trần Thị Lan');
    await dialog.getByLabel('Phòng ban', { exact: true }).selectOption({ label: 'Nghiên cứu' });
    await dialog.getByLabel('Chức danh', { exact: true }).fill('Giám đốc nghiên cứu');
  });

  // The primary position in Engineering, a secondary one in Research reporting to Lan there.
  await addEmployee(page, org.slug, async (dialog) => {
    await dialog.getByLabel('Họ và tên').fill('Nguyễn Văn An');
    await dialog.getByLabel('Phòng ban', { exact: true }).selectOption({ label: 'Kỹ thuật' });
    await dialog.getByLabel('Chức danh', { exact: true }).fill('Kỹ sư phần mềm');
    await dialog.getByRole('button', { name: '+ Thêm vị trí kiêm nhiệm' }).click();
    const dept = dialog.getByLabel('Phòng ban kiêm nhiệm 1');
    // The primary department is not offered again.
    await expect(dept.locator('option', { hasText: 'Kỹ thuật' })).toHaveCount(0);
    await dept.selectOption({ label: 'Nghiên cứu' });
    await dialog.getByLabel('Chức danh kiêm nhiệm 1').fill('Trưởng nhóm AI');
    await dialog
      .getByLabel('Quản lý tại vị trí kiêm nhiệm 1')
      .selectOption({ label: 'Trần Thị Lan — Giám đốc nghiên cứu' });
  });

  // The record lists it.
  await expect(page.getByRole('heading', { name: 'Nguyễn Văn An' })).toBeVisible();
  await expect(page.getByText('Kiêm nhiệm: Trưởng nhóm AI · Nghiên cứu')).toBeVisible();
  await expect(page.getByText('quản lý: Trần Thị Lan')).toBeVisible();
  const anUrl = page.url();

  // Lan's record shows An as a report in a secondary position.
  await page
    .getByRole('link', { name: /Trần Thị Lan/ })
    .first()
    .click();
  await expect(page.getByText('Cấp dưới ở vị trí kiêm nhiệm (1)')).toBeVisible();
  await expect(page.getByRole('link', { name: /Nguyễn Văn An/ })).toBeVisible();

  // Filtering the people list by Research finds An too; the department column mentions it.
  await page.goto(`/vi/${org.slug}/people/employees`);
  await page.getByLabel('Mọi phòng ban').selectOption({ label: 'Nghiên cứu' });
  await expect(page.getByRole('link', { name: /Nguyễn Văn An/ })).toBeVisible();
  await expect(page.getByText('+ Nghiên cứu (kiêm nhiệm)')).toBeVisible();

  // Research counts both people; Engineering one.
  await page.goto(`/vi/${org.slug}/people/departments`);
  await expect(
    page
      .getByRole('row', { name: /Nghiên cứu/ })
      .getByRole('cell')
      .nth(3),
  ).toHaveText('2');
  await expect(
    page
      .getByRole('row', { name: /Kỹ thuật/ })
      .getByRole('cell')
      .nth(3),
  ).toHaveText('1');

  // A department where someone still holds a secondary position can't be deleted.
  page.once('dialog', (d) => d.accept());
  await page
    .getByRole('row', { name: /Nghiên cứu/ })
    .getByRole('button', { name: 'Xoá' })
    .click();
  await expect(page.getByText(/Phòng ban còn 0 phòng ban con và 2 nhân sự/)).toBeVisible();

  // The chart, by department: An is in Research, marked as concurrent.
  await page.goto(`/vi/${org.slug}/people`);
  const research = page
    .locator('li', { has: page.getByRole('heading', { name: 'Nghiên cứu' }) })
    .first();
  await expect(research.getByText('2 người')).toBeVisible();
  await research.getByRole('button', { name: /Xem thành viên/ }).click();
  await expect(
    research.getByRole('link', { name: /Nguyễn Văn An.*Kiêm nhiệm.*Trưởng nhóm AI/ }),
  ).toBeVisible();

  // …and by manager: An hangs under Lan as a concurrent report.
  await page.getByRole('radio', { name: 'Theo quản lý trực tiếp' }).click();
  const lan = page.locator('li', { has: page.getByRole('link', { name: /Trần Thị Lan/ }) }).first();
  await expect(lan.getByRole('link', { name: /Nguyễn Văn An.*Kiêm nhiệm/ })).toBeVisible();

  // Removing the secondary position takes it off everywhere.
  await page.goto(anUrl);
  await page.getByRole('button', { name: 'Sửa', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Phòng ban kiêm nhiệm 1')).toHaveValue(/.+/);
  await dialog.getByRole('button', { name: 'Bỏ vị trí kiêm nhiệm 1' }).click();
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Kiêm nhiệm:/)).toHaveCount(0);
});

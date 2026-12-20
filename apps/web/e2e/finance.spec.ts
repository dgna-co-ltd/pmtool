import { test, expect } from '@playwright/test';
import { createOrganization, createProject, makeOrg, makeProject, makeUser, registerUser } from './helpers';

test('recording, editing, filtering and deleting project expenses, rolled up on the finance overview', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await registerUser(page, makeUser('fin'));
  const org = makeOrg('fin');
  await createOrganization(page, org);
  const project = makeProject('FIN');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);

  // The owner sees the finance tab and records two expenses.
  // Both the sidebar (organization overview) and the project's own tab offer it.
  await expect(page.getByRole('link', { name: 'Tài chính' })).toHaveCount(2);
  await page.goto(`/vi/${org.slug}/projects/${project.key}/finance`);
  await expect(page.getByRole('heading', { name: 'Tài chính dự án' })).toBeVisible();
  await expect(page.getByText('Chưa ghi nhận khoản chi nào')).toBeVisible();

  const record = async (description: string, amount: string, category: string, vendor?: string) => {
    await page.getByRole('button', { name: '+ Ghi khoản chi' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Hạng mục').selectOption({ label: category });
    await dialog.getByLabel('Nội dung').fill(description);
    await dialog.getByLabel('Số tiền (VND)').fill(amount);
    if (vendor) await dialog.getByLabel('Nhà cung cấp').fill(vendor);
    await dialog.getByRole('button', { name: 'Ghi khoản chi' }).click();
    await expect(dialog).toBeHidden();
  };
  await record('Thuê đội phát triển', '3500000000', 'Thuê ngoài', 'Công ty ABC');
  await record('Bản quyền phần mềm', '12.500.000', 'Phần mềm, dịch vụ');

  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table).toContainText('3.500.000.000 ₫');
  await expect(table).toContainText('Công ty ABC');
  await expect(page.getByText('3.512.500.000 ₫').first()).toBeVisible();

  // Edit the amount.
  await page.getByRole('button', { name: 'Sửa: Thuê đội phát triển' }).click();
  const edit = page.getByRole('dialog');
  await expect(edit.getByLabel('Số tiền (VND)')).toHaveValue('3.500.000.000');
  await edit.getByLabel('Số tiền (VND)').fill('3000000000');
  await edit.getByRole('button', { name: 'Lưu' }).click();
  await expect(edit).toBeHidden();
  await expect(table).toContainText('3.000.000.000 ₫');

  // Filter by category shows the filtered total.
  await page.getByLabel('Lọc theo hạng mục').selectOption({ label: 'Phần mềm, dịch vụ' });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(page.getByText('1 khoản · tổng')).toBeVisible();
  await page.getByLabel('Lọc theo hạng mục').selectOption({ label: 'Tất cả hạng mục' });

  // The organization overview adds it up per project.
  await page.goto(`/vi/${org.slug}/finance`);
  await expect(page.getByRole('heading', { name: 'Tài chính', exact: true })).toBeVisible();
  const row = page.getByRole('row', { name: new RegExp(project.name) });
  await expect(row).toContainText('3.012.500.000 ₫');
  await expect(row).toContainText('100%');

  // Delete one from the project page.
  await row.getByRole('link', { name: project.name }).click();
  await page.waitForURL(/\/finance$/);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Xoá: Bản quyền phần mềm' }).click();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);

  // Members settings: the owner always has access; the box is ticked and locked.
  await page.goto(`/vi/${org.slug}/settings`);
  const box = page.getByRole('checkbox', { name: /^Tài chính:/ }).first();
  await expect(box).toBeChecked();
  await expect(box).toBeDisabled();
});

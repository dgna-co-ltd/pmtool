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

  // Payment: recorded expenses default to paid; one recorded as owed by bank transfer, then settled from the list.
  await expect(table.getByRole('button', { name: /^Đánh dấu chưa thanh toán:/ })).toHaveCount(2);
  await page.getByRole('button', { name: '+ Ghi khoản chi' }).click();
  const owed = page.getByRole('dialog');
  await owed.getByLabel('Nội dung').fill('Tư vấn bảo mật');
  await owed.getByLabel('Số tiền (VND)').fill('8000000');
  await owed.getByLabel('Trạng thái thanh toán').selectOption({ label: 'Chưa thanh toán' });
  await owed.getByLabel('Hình thức thanh toán').selectOption({ label: 'Chuyển khoản' });
  await owed.getByRole('button', { name: 'Ghi khoản chi' }).click();
  await expect(owed).toBeHidden();
  const owedRow = table.getByRole('row').filter({ hasText: 'Tư vấn bảo mật' });
  await expect(owedRow).toContainText('Chuyển khoản');
  await expect(owedRow).toContainText('Chưa TT');
  await expect(page.getByText('1 khoản chưa thanh toán · 8.000.000 ₫')).toBeVisible();
  await page.getByLabel('Lọc theo trạng thái thanh toán').selectOption({ label: 'Chưa thanh toán' });
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByLabel('Lọc theo trạng thái thanh toán').selectOption({ label: 'Mọi trạng thái TT' });
  await owedRow.getByRole('button', { name: 'Đánh dấu đã thanh toán: Tư vấn bảo mật' }).click();
  await expect(owedRow).toContainText('Đã TT');
  await expect(page.getByText(/khoản chưa thanh toán/)).toHaveCount(0);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Xoá: Tư vấn bảo mật' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);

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

test('a monthly recurring expense records the months already due, can be paused, and keeps its expenses when deleted', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await registerUser(page, makeUser('rec'));
  const org = makeOrg('rec');
  await createOrganization(page, org);
  const project = makeProject('REC');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);
  await page.goto(`/vi/${org.slug}/projects/${project.key}/finance`);

  // Started on the 1st two months ago: three months are due right away.
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const startKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;

  await page.getByRole('button', { name: '+ Ghi khoản chi' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Lặp lại hàng tháng').check();
  await expect(dialog.getByText(/vào ngày \d+ mỗi tháng/)).toBeVisible();
  await expect(dialog.getByLabel('Số chứng từ / hoá đơn')).toHaveCount(0);
  await dialog.getByLabel('Ngày bắt đầu').fill(startKey);
  await dialog.getByLabel('Hạng mục').selectOption({ label: 'Thuê ngoài' });
  await dialog.getByLabel('Nội dung').fill('Thuê văn phòng');
  await dialog.getByLabel('Số tiền mỗi tháng (VND)').fill('10000000');
  await dialog.getByRole('button', { name: 'Tạo khoản định kỳ' }).click();
  await expect(dialog).toBeHidden();

  const rule = page.getByRole('listitem', { name: 'Thuê văn phòng' });
  await expect(rule).toContainText('Đang chạy');
  await expect(rule).toContainText('Ngày 1 hàng tháng');
  await expect(rule).toContainText('10.000.000 ₫/tháng');
  await expect(rule).toContainText('đã ghi 3 lần, 30.000.000 ₫');
  const table = page.getByRole('table');
  await expect(table.getByRole('row').filter({ hasText: 'Thuê văn phòng' })).toHaveCount(3);
  await expect(table.getByText('🔁 Định kỳ')).toHaveCount(3);
  await expect(table.getByRole('button', { name: /^Đánh dấu đã thanh toán: Thuê văn phòng/ })).toHaveCount(3);
  await expect(page.getByText('Định kỳ: 10.000.000 ₫/tháng')).toBeVisible();

  // Pause, then edit the amount for future months.
  await rule.getByRole('button', { name: /^Tạm dừng:/ }).click();
  await expect(rule).toContainText('Tạm dừng');
  await rule.getByRole('button', { name: /^Sửa:/ }).click();
  const edit = page.getByRole('dialog');
  await expect(edit.getByText(/Ngày 1 hàng tháng, từ/)).toBeVisible();
  await edit.getByLabel('Số tiền mỗi tháng (VND)').fill('12000000');
  await edit.getByRole('button', { name: 'Lưu' }).click();
  await expect(edit).toBeHidden();
  await expect(rule).toContainText('12.000.000 ₫/tháng');
  await rule.getByRole('button', { name: /^Tiếp tục:/ }).click();
  await expect(rule).toContainText('Đang chạy');

  // Deleting the rule keeps the three expenses.
  page.once('dialog', (d) => d.accept());
  await rule.getByRole('button', { name: /^Xoá:/ }).click();
  await expect(page.getByRole('listitem', { name: 'Thuê văn phòng' })).toHaveCount(0);
  await expect(table.getByRole('row').filter({ hasText: 'Thuê văn phòng' })).toHaveCount(3);
});

test('owners manage their own expense categories: add, rename, reorder, hide a used one, delete an unused one', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await registerUser(page, makeUser('cat'));
  const org = makeOrg('cat');
  await createOrganization(page, org);
  const project = makeProject('CAT');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, project);

  // The finance overview links to the category list in the organization settings.
  await page.goto(`/vi/${org.slug}/finance`);
  await page.getByRole('link', { name: 'Quản lý hạng mục' }).click();
  const card = page.locator('#finance-categories');
  await expect(card.getByRole('heading', { name: 'Hạng mục chi phí' })).toBeVisible();
  await expect(card.getByRole('listitem')).toHaveCount(6);

  await card.getByLabel('Tên hạng mục').fill('Marketing');
  await card.getByRole('button', { name: 'Thêm hạng mục' }).click();
  await expect(card.getByRole('listitem')).toHaveCount(7);
  await card.getByRole('button', { name: 'Đổi tên: Marketing' }).click();
  await card.getByRole('listitem').last().getByLabel('Tên hạng mục').fill('Quảng cáo');
  await card.getByRole('button', { name: 'Lưu' }).click();
  await card.getByRole('button', { name: 'Lên trên: Quảng cáo' }).click();
  await expect(card.getByRole('listitem').nth(5)).toHaveAccessibleName('Quảng cáo');

  // Record an expense under it.
  await page.goto(`/vi/${org.slug}/projects/${project.key}/finance`);
  await page.getByRole('button', { name: '+ Ghi khoản chi' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Hạng mục')).toHaveValue(/.+/);
  await dialog.getByLabel('Hạng mục').selectOption({ label: 'Quảng cáo' });
  await dialog.getByLabel('Nội dung').fill('Quảng cáo Facebook');
  await dialog.getByLabel('Số tiền (VND)').fill('5000000');
  await dialog.getByRole('button', { name: 'Ghi khoản chi' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('table')).toContainText('Quảng cáo Facebook');

  // A used category cannot be deleted, only hidden; hidden ones leave the picker but stay on old expenses.
  await page.goto(`/vi/${org.slug}/settings`);
  const used = card.getByRole('listitem', { name: 'Quảng cáo' });
  await expect(used).toContainText('1 khoản chi');
  await expect(card.getByRole('button', { name: 'Xoá: Quảng cáo' })).toBeDisabled();
  await card.getByRole('button', { name: 'Ẩn: Quảng cáo' }).click();
  await expect(used).toContainText('Đã ẩn');
  page.once('dialog', (d) => d.accept());
  await card.getByRole('button', { name: 'Xoá: Đi lại, công tác' }).click();
  await expect(card.getByRole('listitem')).toHaveCount(6);

  await page.goto(`/vi/${org.slug}/projects/${project.key}/finance`);
  await expect(page.getByRole('table')).toContainText('Quảng cáo');
  await page.getByRole('button', { name: '+ Ghi khoản chi' }).click();
  await expect(dialog.getByLabel('Hạng mục').locator('option', { hasText: 'Quảng cáo' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Huỷ' }).click();
  await page.getByRole('button', { name: 'Sửa: Quảng cáo Facebook' }).click();
  await expect(dialog.getByLabel('Hạng mục').locator('option:checked')).toHaveText('Quảng cáo');
});

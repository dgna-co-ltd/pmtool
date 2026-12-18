import { test, expect } from '@playwright/test';
import { addTask, createOrganization, createProject, makeOrg, makeProject, makeUser, registerUser } from './helpers';

test('grouping projects into a program: roll-up, adding, creating inside, moving out and deleting', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const owner = makeUser('prog');
  await registerUser(page, owner);
  const org = makeOrg('prog');
  await createOrganization(page, org);

  const erp = makeProject('ERP');
  const crm = makeProject('CRM');
  for (const p of [erp, crm]) {
    await page.goto(`/vi/${org.slug}/projects`);
    await createProject(page, p);
  }
  // One task in CRM, two in ERP.
  await addTask(page, 'Việc một');
  await page.goto(`/vi/${org.slug}/projects/${erp.key}/tasks`);
  await addTask(page, 'Phân tích yêu cầu');
  await addTask(page, 'Cài đặt hệ thống');
  await expect(page.getByText('Cài đặt hệ thống')).toBeVisible();

  // Create the program from the sidebar, with ERP in it from the start.
  await page.getByRole('link', { name: 'Chương trình' }).first().click();
  await expect(page.getByText(/Chưa có chương trình nào/)).toBeVisible();
  await page.getByRole('button', { name: '+ Tạo chương trình' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên chương trình').fill('Chuyển đổi số');
  await expect(dialog.getByLabel('Mã chương trình')).toHaveValue('CDS');
  await dialog.getByLabel('Mục tiêu / mô tả').fill('Số hoá toàn bộ vận hành trong năm 2027');
  await dialog.getByRole('checkbox', { name: new RegExp(erp.key) }).check();
  await dialog.getByRole('button', { name: 'Tạo chương trình' }).click();
  await page.waitForURL(/programs\/CDS$/);

  await expect(page.getByRole('heading', { name: 'Chuyển đổi số' })).toBeVisible();
  await expect(page.getByText('Các dự án (1)')).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(`${erp.key}.*ERP Project`) }).first()).toBeVisible();

  // Add the existing CRM project.
  await page.getByLabel('Chọn dự án có sẵn để thêm').selectOption({ label: `${crm.key} — CRM Project` });
  await page.getByRole('button', { name: 'Thêm', exact: true }).click();
  await expect(page.getByText('Các dự án (2)')).toBeVisible();

  // A new project made from the program's page lands in it, and its header links back.
  await page.getByRole('button', { name: '+ Dự án mới' }).click();
  const create = page.getByRole('dialog');
  await create.getByLabel('Tên dự án').fill('Đào tạo');
  await create.getByLabel('Mã dự án').fill('DAOTAO');
  await create.getByRole('button', { name: 'Tạo dự án' }).click();
  await page.waitForURL(/projects\/DAOTAO/);
  await page.getByRole('link', { name: 'Chương trình: Chuyển đổi số' }).click();
  await page.waitForURL(/programs\/CDS$/);
  await expect(page.getByText('Các dự án (3)')).toBeVisible();
  await expect(page.getByText('0/3 việc xong')).toBeVisible();

  // The projects list is grouped under the program.
  await page.goto(`/vi/${org.slug}/projects`);
  const groupRow = page.getByRole('row', { name: /CDS Chuyển đổi số/ });
  await expect(groupRow).toBeVisible();

  // Moving ERP out of the program from its settings.
  await page.goto(`/vi/${org.slug}/projects/${erp.key}/settings`);
  await expect(page.getByLabel('Chương trình')).toHaveValue(/.+/);
  await page.getByLabel('Chương trình').selectOption({ label: '— Không thuộc chương trình —' });
  await page.getByRole('button', { name: 'Lưu' }).first().click();
  await expect(page.getByRole('link', { name: /Chương trình:/ })).toHaveCount(0);

  // The program card shows two projects now.
  await page.goto(`/vi/${org.slug}/programs`);
  await expect(page.getByText('2 dự án')).toBeVisible();

  // Removing CRM from the program page.
  await page.getByRole('link', { name: 'Chuyển đổi số' }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Bỏ CRM Project khỏi chương trình' }).click();
  await expect(page.getByText('Các dự án (1)')).toBeVisible();

  // Deleting the program keeps the projects.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Xoá', exact: true }).click();
  await page.waitForURL(/\/programs$/);
  await expect(page.getByText(/Chưa có chương trình nào/)).toBeVisible();
  await page.goto(`/vi/${org.slug}/projects`);
  await expect(page.getByRole('link', { name: 'Đào tạo' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Không thuộc chương trình/ })).toHaveCount(0);
});

test('projects and programs are listed most urgent first, and changing a priority reorders them', async ({ page }) => {
  test.setTimeout(120_000);
  const owner = makeUser('prio');
  await registerUser(page, owner);
  const org = makeOrg('prio');
  await createOrganization(page, org);

  const low = makeProject('LOW');
  const hot = makeProject('HOT');
  await page.goto(`/vi/${org.slug}/projects`);
  await createProject(page, low);
  // The second project is made critical in the create form.
  await page.goto(`/vi/${org.slug}/projects`);
  await page.getByRole('button', { name: 'Tạo dự án' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Tên dự án').fill(hot.name);
  await dialog.getByLabel('Mã dự án').fill(hot.key);
  await expect(dialog.getByLabel('Độ ưu tiên')).toHaveValue('MEDIUM');
  await dialog.getByLabel('Độ ưu tiên').selectOption({ label: 'Khẩn cấp' });
  await dialog.getByRole('button', { name: 'Tạo dự án' }).click();
  await page.waitForURL(new RegExp(hot.key));

  const firstProject = () => page.getByRole('row').nth(1);
  await page.goto(`/vi/${org.slug}/projects`);
  await expect(firstProject()).toContainText(hot.key);
  await expect(firstProject()).toContainText('Khẩn cấp');

  // Raising the other one above it from its settings.
  await page.goto(`/vi/${org.slug}/projects/${low.key}/settings`);
  await page.getByLabel('Độ ưu tiên').selectOption({ label: 'Khẩn cấp' });
  await page.getByRole('button', { name: 'Lưu' }).first().click();
  await expect(page.getByLabel('Độ ưu tiên')).toHaveValue('CRITICAL');
  // Both critical now; lowering HOT puts LOW on top.
  await page.goto(`/vi/${org.slug}/projects/${hot.key}/settings`);
  await page.getByLabel('Độ ưu tiên').selectOption({ label: 'Thấp' });
  await page.getByRole('button', { name: 'Lưu' }).first().click();
  await expect(page.getByLabel('Độ ưu tiên')).toHaveValue('LOW');
  await page.goto(`/vi/${org.slug}/projects`);
  await expect(firstProject()).toContainText(low.key);

  // Programs: a high one goes ahead of a medium one made earlier.
  for (const [name, level] of [
    ['Vận hành', null],
    ['Khẩn trương', 'Cao'],
  ] as const) {
    await page.goto(`/vi/${org.slug}/programs`);
    await page.getByRole('button', { name: '+ Tạo chương trình' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Tên chương trình').fill(name);
    if (level) await form.getByLabel('Độ ưu tiên').selectOption({ label: level });
    await form.getByRole('button', { name: 'Tạo chương trình' }).click();
    await page.waitForURL(/programs\/[A-Z]/);
  }
  await page.goto(`/vi/${org.slug}/programs`);
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Khẩn trương');
});

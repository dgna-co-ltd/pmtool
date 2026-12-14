import { test, expect } from '@playwright/test';
import { makeUser, registerUser } from './helpers';

test('register, log out, then log back in with the same credentials', async ({ page }) => {
  const user = makeUser('auth');
  await registerUser(page, user);

  // Registering lands a brand-new account on onboarding (no org yet): create-or-join, create tab active by default.
  await expect(page.getByText('Bắt đầu với PMTool')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Tạo tổ chức mới' })).toHaveAttribute('aria-selected', 'true');

  await page.goto('/vi/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Mật khẩu').fill(user.password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();

  // No org yet -> login redirects to onboarding too.
  await page.waitForURL(/onboarding\/create-organization/, { timeout: 15_000 });
});

test('rejects login with the wrong password', async ({ page }) => {
  const user = makeUser('authbad');
  await registerUser(page, user);

  await page.goto('/vi/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Mật khẩu').fill('WrongPassword123!');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();

  await expect(page.getByRole('alert')).toBeVisible({ timeout: 10_000 });
  await expect(page).toHaveURL(/\/login/);
});

test('"Ghi nhớ đăng nhập": ticked keeps the sign-in after the browser closes, unticked does not', async ({
  page,
  context,
}) => {
  const user = makeUser('remember');
  await registerUser(page, user);
  const refreshCookie = async () => (await context.cookies()).find((c) => c.name === 'refresh_token');
  const signIn = async (remember: boolean) => {
    await context.clearCookies();
    await page.goto('/vi/login');
    const box = page.getByLabel('Ghi nhớ đăng nhập');
    await expect(box).toBeChecked();
    if (!remember) {
      await box.uncheck();
      await expect(page.getByText(/Bỏ chọn khi dùng máy tính chung/)).toBeVisible();
    }
    await page.getByLabel('Email').fill(user.email);
    await page.getByLabel('Mật khẩu').fill(user.password);
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await page.waitForURL(/onboarding\/create-organization/, { timeout: 15_000 });
  };

  // Ticked (the default): the cookie is dated about 30 days out.
  await signIn(true);
  const kept = await refreshCookie();
  expect(kept!.expires * 1000 - Date.now()).toBeGreaterThan(29 * 86_400_000);

  // Unticked: a session cookie (expires -1) that the browser drops when it closes,
  // yet the sign-in still survives a reload while the browser stays open.
  await signIn(false);
  expect((await refreshCookie())!.expires).toBe(-1);
  await page.reload();
  await expect(page.getByText('Bắt đầu với PMTool')).toBeVisible();
  expect((await refreshCookie())!.expires).toBe(-1);
});

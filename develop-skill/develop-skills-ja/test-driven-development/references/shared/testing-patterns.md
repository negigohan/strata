# テストの書き方（JavaScript／TypeScript）

Jest、React Testing Library、Supertest、Playwrightの書き方の例である。
準備・実行・確認の順序、名前の付け方、モックの使い方などの考え方は、どの環境でも同じである。
書き方とツールだけがJSとTS向けである。
他の環境では、同じ考え方をそのプロジェクトのテストの枠組みと実行コマンドで使う。

## テストの形（準備、実行、確認）

```typescript
it('期待する挙動を説明する', () => {
  // 準備：入力と前提を用意する
  const input = { title: 'テストタスク', priority: 'high' };

  // 実行
  const result = createTask(input);

  // 確認
  expect(result.title).toBe('テストタスク');
  expect(result.priority).toBe('high');
  expect(result.status).toBe('pending');
});
```

## テストケース名の付け方

対象、期待する挙動、条件が分かる名前にする：

```typescript
describe('TaskService.createTask', () => {
  it('初期状態pendingでタスクを作る', () => {});
  it('タイトルが空ならValidationErrorを投げる', () => {});
  it('タイトルの前後の空白を取り除く', () => {});
  it('タスクごとに違うIDを作る', () => {});
});
```

## よく使う確認方法

```typescript
// 等しいかどうか
expect(result).toBe(expected);           // 同じ値か（===）
expect(result).toEqual(expected);        // 中身が同じか
expect(result).toStrictEqual(expected);  // 中身と型が同じか

// 真偽と存在
expect(result).toBeTruthy();
expect(result).toBeFalsy();
expect(result).toBeNull();
expect(result).toBeDefined();
expect(result).toBeUndefined();

// 数値
expect(result).toBeGreaterThan(5);
expect(result).toBeLessThanOrEqual(10);
expect(result).toBeCloseTo(0.3, 5);      // 小数の誤差を許す

// 文字列
expect(result).toMatch(/pattern/);
expect(result).toContain('部分文字列');

// 配列とオブジェクト
expect(array).toContain(item);
expect(array).toHaveLength(3);
expect(object).toHaveProperty('key', 'value');

// エラー
expect(() => fn()).toThrow();
expect(() => fn()).toThrow(ValidationError);
expect(() => fn()).toThrow('特定のメッセージ');

// 非同期
await expect(asyncFn()).resolves.toBe(value);
await expect(asyncFn()).rejects.toThrow(Error);
```

## モックの書き方

### モック関数

```typescript
const mockFn = jest.fn();
mockFn.mockReturnValue(42);
mockFn.mockResolvedValue({ data: 'test' });
mockFn.mockImplementation((x) => x * 2);

expect(mockFn).toHaveBeenCalled();
expect(mockFn).toHaveBeenCalledWith('arg1', 'arg2');
expect(mockFn).toHaveBeenCalledTimes(3);
```

### モジュールのモック

```typescript
// モジュール全体を置き換える
jest.mock('./database', () => ({
  query: jest.fn().mockResolvedValue([{ id: 1, title: 'Test' }]),
}));

// 一部だけ置き換える
jest.mock('./utils', () => ({
  ...jest.requireActual('./utils'),
  generateId: jest.fn().mockReturnValue('test-id'),
}));
```

### モックは境界だけにする

モックにしてよいもの：

- DBへの問い合わせ
- HTTP通信
- ファイルの読み書き
- 外部APIの呼び出し
- 必要なら時刻

モックにしないもの：

- 内部の補助関数
- 業務ロジック
- データの変換
- 入力の検証
- 純粋な関数

## Reactコンポーネントのテスト

要素は、テスト用のIDではなく、役割とラベルで探す：

```tsx
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

describe('TaskForm', () => {
  it('入力した内容で送信する', async () => {
    const onSubmit = jest.fn();
    render(<TaskForm onSubmit={onSubmit} />);

    await screen.findByRole('textbox', { name: /title/i });
    fireEvent.change(screen.getByRole('textbox', { name: /title/i }), {
      target: { value: '新しいタスク' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create/i }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ title: '新しいタスク' });
    });
  });

  it('タイトルが空なら検証エラーを表示する', async () => {
    render(<TaskForm onSubmit={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /create/i }));

    expect(await screen.findByText(/title is required/i)).toBeInTheDocument();
  });
});
```

## APIテスト（単体試験）

APIの自動テストは単体試験に含める。結合試験は自動化しない実環境の試験であり、ここには含めない。

```typescript
import request from 'supertest';
import { app } from '../src/app';

describe('POST /api/tasks', () => {
  it('タスクを作り、201を返す', async () => {
    const response = await request(app)
      .post('/api/tasks')
      .send({ title: 'テストタスク' })
      .set('Authorization', `Bearer ${testToken}`)
      .expect(201);

    expect(response.body).toMatchObject({
      id: expect.any(String),
      title: 'テストタスク',
      status: 'pending',
    });
  });

  it('入力が不正なら422を返す', async () => {
    const response = await request(app)
      .post('/api/tasks')
      .send({ title: '' })
      .set('Authorization', `Bearer ${testToken}`)
      .expect(422);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('認証がなければ401を返す', async () => {
    await request(app)
      .post('/api/tasks')
      .send({ title: 'テスト' })
      .expect(401);
  });
});
```

## 画面試験（Playwright）

```typescript
import { test, expect } from '@playwright/test';

test('タスクを作って完了できる', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: /email/i }).fill('test@example.com');
  await page.getByLabel(/password/i).fill('testpass123');
  await page.getByRole('button', { name: /log in/i }).click();

  await page.getByRole('button', { name: /new task/i }).click();
  await page.getByRole('textbox', { name: /title/i }).fill('買い物');
  await page.getByRole('button', { name: /create/i }).click();

  const task = page.getByRole('listitem').filter({ hasText: /買い物/i });
  await expect(task).toBeVisible();

  await task.getByRole('checkbox', { name: /complete 買い物/i }).check();
  await expect(task).toHaveCSS('text-decoration-line', 'line-through');
});
```

## 避ける書き方

| 書き方 | 問題 | 直し方 |
|---|---|---|
| 内部の作りをテストする | 整理で壊れる | 入力と出力を確認する |
| 何でもスナップショットにする | 差分を誰も見ない | 具体的な値を確認する |
| 変更できる状態を共有する | テスト同士が影響し合う | 各テストで準備と後始末をする |
| 他人のコードをテストする | 自分のバグではない | 境界をモックにする |
| 通すためにテストを飛ばす | 本当のバグを隠す | テストを直すか消す |
| `test.skip` を放置する | 使われないコードが残る | 直すか消す |
| 確認が大まかすぎる | 退行に気付けない | 具体的に確認する |
| 非同期のエラーを扱わない | 失敗が隠れて誤って通る | 非同期テストは必ず `await` する |

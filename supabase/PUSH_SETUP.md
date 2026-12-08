# PUSH 通知の準備（Supabase 管理画面での作業）

通知用の鍵（Secrets の VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY）は家族タスクと共通で、登録済み。

## 1. 通知を送る処理（Edge Function）を登録する
1. Supabase の管理画面 → **Edge Functions** → **Deploy a new function** → **Via Editor**
2. 関数名を **`kakeibo-push`** にする（違う名前だと動かない。後から変更できない）
3. エディタの中身をすべて消し、`supabase/functions/kakeibo-push/index.ts` の中身を貼り付ける
4. **Deploy function** を押す（**Verify JWT** はオンのまま）

## 2. SQL を実行する
SQL Editor で `supabase/push.sql` を実行する。

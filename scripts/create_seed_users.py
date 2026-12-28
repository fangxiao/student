"""批量在 agent.ailearning.top 生成免邮箱验证的种子学生账号。

用法：
  cd /Users/admin/work/project/student/api
  uv run python ../scripts/create_seed_users.py --count 10 --prefix stu --domain 163.com
"""

import argparse
import getpass
import secrets
import string
import sys
from pathlib import Path

import httpx


def gen_password(length: int = 8) -> str:
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
    suffix = "".join(secrets.choice(alphabet) for _ in range(length - 3))
    return f"Stu{suffix}"


def main() -> None:
    parser = argparse.ArgumentParser(description="批量创建种子学生账号（免收验证邮件）")
    parser.add_argument("--base-url", default="https://agent.ailearning.top")
    parser.add_argument("--prefix", default="stu", help="账号前缀，默认 stu")
    parser.add_argument("--domain", default="163.com", help="邮箱域名，默认 163.com")
    parser.add_argument("--start", type=int, default=1, help="起始编号，默认 1")
    parser.add_argument("--count", type=int, default=10, help="生成数量，默认 10")
    parser.add_argument("--invite-code", default="", help="若平台开启邀请码制，可传入")
    args = parser.parse_args()

    base = args.base_url.rstrip("/")
    print(f"目标平台：{base}")
    admin_email = input("请输入平台管理员邮箱: ").strip()
    admin_password = getpass.getpass("请输入平台管理员密码(不回显): ")
    invite_code = args.invite_code.strip() or input("注册邀请码(若未开启直接回车): ").strip()

    with httpx.Client(base_url=base, timeout=30.0) as client:
        # 1. 管理员登录
        login_resp = client.post(
            "/api/auth/login",
            json={"email": admin_email, "password": admin_password},
        )
        if login_resp.status_code != 200:
            print(f"❌ 管理员登录失败 ({login_resp.status_code}): {login_resp.text}")
            sys.exit(1)
        login_data = login_resp.json()
        admin_token = login_data.get("access_token") or login_data.get("token")
        if not admin_token:
            print("❌ 未获取到管理员 token")
            sys.exit(1)
        admin_headers = {"Authorization": f"Bearer {admin_token}"}
        print("✅ 管理员登录成功，开始批量创建种子账号...\n")

        created: list[tuple[str, str, str]] = []
        for idx in range(args.start, args.start + args.count):
            short_id = f"{args.prefix}{idx:02d}"
            email = f"{short_id}@{args.domain}"
            pwd = gen_password()

            reg_body: dict = {"email": email, "password": pwd}
            if invite_code:
                reg_body["invite_code"] = invite_code

            reg_resp = client.post("/api/auth/register", json=reg_body)
            if reg_resp.status_code == 409:
                print(f"⏭️  {email} 已存在，跳过")
                continue
            if reg_resp.status_code not in (200, 201):
                print(f"⚠️  {email} 注册失败 ({reg_resp.status_code}): {reg_resp.text}")
                if reg_resp.status_code == 429:
                    print("   触发平台注册限频，已停止继续创建，前面成功账号已保留。")
                    break
                continue

            user_id = reg_resp.json().get("id")
            if user_id:
                verify_resp = client.patch(
                    f"/api/admin/users/{user_id}",
                    headers=admin_headers,
                    json={"email_verified": True},
                )
                if verify_resp.status_code != 200:
                    print(
                        f"⚠️  {email} 已注册但手动核验失败 ({verify_resp.status_code}): "
                        f"{verify_resp.text}"
                    )
                    continue

            created.append((short_id, email, pwd))
            print(f"✅ 已创建并免验激活：{short_id}  ({email})  密码：{pwd}")

    if not created:
        print("\n本次未新增任何账号。")
        return

    print("\n================ 种子学生账号清单（可直接发给学生） ================")
    print("登录地址：https://student.ailearning.top/login （支持直接输短学号）\n")
    print("| 学号(短账号) | 完整邮箱 | 初始密码 |")
    print("| :--- | :--- | :--- |")
    lines = [
        "登录地址：https://student.ailearning.top/login （直接输学号或完整邮箱均可）",
        "",
        "| 学号(短账号) | 完整邮箱 | 初始密码 |",
        "| :--- | :--- | :--- |",
    ]
    for short_id, email, pwd in created:
        row = f"| {short_id} | {email} | `{pwd}` |"
        print(row)
        lines.append(row)

    out_file = Path(__file__).resolve().parent / "seed_users.local.md"
    out_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\n📄 清单已保存到本地（已 gitignore）：{out_file}")


if __name__ == "__main__":
    main()

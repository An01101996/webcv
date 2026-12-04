# WEBCV — Hồ sơ & Portfolio

Trang hồ sơ cá nhân của **Đào Thị Hương Liên** — Sushi-Meisterin & Chef de Partie.
Bản deploy tĩnh (GitHub Pages), đa ngôn ngữ: Đức / Anh / Trung / Việt.

## Cấu trúc

| File | Mô tả |
|---|---|
| `index.html` | Trang hồ sơ chính (static, Tailwind CDN + Lucide) |
| `avatar.svg` | Ảnh đại diện / minh họa mặc định |
| `favicon.png` | Favicon dự phòng |
| `cai-dat.html` | Trang cài đặt (chỉ hoạt động khi có backend Node) |
| `cai-dat/index.html` | Redirect `/cai-dat` → `/cai-dat.html` (GitHub Pages) |
| `uploads/avatar.png` | Ảnh đại diện thật (nếu dùng bản tĩnh) |
| `server.js` | Server Node phục vụ file tĩnh + API upload ảnh |
| `CNAME` | Tên miền riêng cho GitHub Pages |

## Chạy cục bộ

```bash
node server.js
```

- Trang chủ: http://localhost:8000/
- Trang cài đặt: http://localhost:8000/cai-dat (mật khẩu trong `.env`)

## Deploy lên GitHub Pages

1. Đẩy code lên nhánh `main`.
2. Vào **Settings → Pages**, chọn Source = `main` / root.
3. File `CNAME` chứa domain sẽ được GitHub dùng tự động.

### Thay ảnh đại diện trên bản tĩnh

Vì GitHub Pages không chạy được `server.js`, ảnh đại diện được cập nhật thủ công:

1. Đặt file ảnh vào `uploads/avatar.png` (đúng tên, ở thư mục `uploads/`).
2. Bỏ comment dòng `uploads/avatar.*` trong `.gitignore` (nếu muốn GitHub theo dõi).
3. Commit & push → trang chủ tự hiển thị ảnh mới.

`index.html` tự dò lần lượt các file `uploads/avatar.{png,jpg,jpeg,webp,svg,gif}`;
nếu không tìm thấy thì giữ nguyên minh họa `avatar.svg`.

## Gắn tên miền riêng

Trong DNS provider, trỏ 4 record A của domain về IP của GitHub Pages:

```
185.199.108.153
185.199.109.153
185.199.110.153
185.199.111.153
```

Nếu dùng Cloudflare, chuyển proxy sang **DNS only** (màu xám cam).
Sau khi DNS lan truyền, GitHub sẽ tự cấp chứng chỉ HTTPS.

## License

MIT

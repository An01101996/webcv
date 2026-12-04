/**
 * ============================================================================
 *  WEBCV - Server tĩnh + Trang cài đặt (/cai-dat)
 * ============================================================================
 *  - Phục vụ file tĩnh (index.html, avatar.svg, ...)
 *  - /cai-dat          : trang cài đặt, yêu cầu đăng nhập bằng mật khẩu trong .env
 *  - /cai-dat/api/*    : API đăng nhập / đăng xuất / upload ảnh đại diện
 *  - Ảnh upload được lưu vào thư mục uploads/ trong dự án (để commit lên GitHub)
 *
 *  Chạy:  node server.js
 *  Không cần cài thêm thư viện nào (chỉ dùng module built-in của Node.js)
 * ============================================================================
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// CẤU HÌNH
// ---------------------------------------------------------------------------

const ROOT = __dirname;
const PORT = process.env.PORT || 8000;
const HOST = process.env.HOST || '0.0.0.0';

const ENV_FILE = path.join(ROOT, '.env');
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const SESSION_COOKIE = 'webcv_session';
const SESSION_TTL = 1000 * 60 * 60 * 8; // 8 giờ
const MAX_UPLOAD = 10 * 1024 * 1024; // 10 MB

/** Định dạng ảnh được phép upload */
const ALLOWED_MIME = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
    'image/gif': '.gif'
};

// ---------------------------------------------------------------------------
// ĐỌC .ENV  (chỉ đọc dòng đầu tiên có nội dung làm mật khẩu)
// ---------------------------------------------------------------------------

function readPasswordFromEnv() {
    try {
        const raw = fs.readFileSync(ENV_FILE, 'utf8');
        // Lấy dòng đầu tiên khác rỗng, bỏ khoảng trắng thừa
        const line = raw.split(/\r?\n/).map(l => l.trim()).find(l => l.length > 0);
        if (!line) {
            console.error('[LỖI] File .env rỗng hoặc không tồn tại.');
            console.error('       Hãy tạo file .env với nội dung: DAOTHIHUONGLIEN1991');
            process.exit(1);
        }
        return line;
    } catch (err) {
        console.error('[LỖI] Không đọc được file .env:', err.message);
        console.error('       Hãy tạo file .env với nội dung: DAOTHIHUONGLIEN1991');
        process.exit(1);
    }
}

const PASSWORD = readPasswordFromEnv();

// ---------------------------------------------------------------------------
// QUẢN LÝ PHIÊN ĐĂNG NHẬP (lưu trong bộ nhớ, mất khi restart server)
// ---------------------------------------------------------------------------

const sessions = new Map(); // token -> { expires }

/** Tạo token phiên ngẫu nhiên */
function createSession() {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { expires: Date.now() + SESSION_TTL });
    return token;
}

/** Kiểm tra token có hợp lệ không */
function isValidSession(token) {
    if (!token) return false;
    const s = sessions.get(token);
    if (!s) return false;
    if (Date.now() > s.expires) {
        sessions.delete(token);
        return false;
    }
    return true;
}

/** So sánh chuỗi an toàn về thời gian (chống timing attack) */
function safeCompare(a, b) {
    const bufA = Buffer.from(String(a));
    const bufB = Buffer.from(String(b));
    if (bufA.length !== bufB.length) {
        // Vẫn so sánh để giữ thời gian ổn định
        crypto.timingSafeEqual(bufA, bufA);
        return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
}

// ---------------------------------------------------------------------------
// TIỆN ÍCH ẢNH ĐẠI DIỆN
// ---------------------------------------------------------------------------

/** Tìm file avatar đã upload hiện tại (trả về null nếu chưa có) */
function findUploadedAvatar() {
    try {
        const files = fs.readdirSync(UPLOAD_DIR);
        const found = files.find(f => /^avatar\.(png|jpe?g|webp|svg|gif)$/i.test(f));
        return found ? path.join(UPLOAD_DIR, found) : null;
    } catch (e) {
        return null;
    }
}

/** Đường dẫn URL công khai của avatar hiện tại (dùng cho img src) */
function currentAvatarUrl() {
    const file = findUploadedAvatar();
    if (!file) return '/avatar.svg';
    const name = path.basename(file);
    return '/uploads/' + name + '?v=' + Date.now();
}

// ---------------------------------------------------------------------------
// TIỆN ÍCH HTTP
// ---------------------------------------------------------------------------

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8',
    '.woff2': 'font/woff2',
    '.md': 'text/markdown; charset=utf-8'
};

function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store'
    });
    res.end(body);
}

function sendText(res, status, text) {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(text);
}

/** Đọc toàn bộ body của request với giới hạn dung lượng */
function readBody(req, limit = MAX_UPLOAD) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > limit) {
                reject(new Error('PAYLOAD_TOO_LARGE'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

/** Lấy cookie từ header */
function getCookie(req, name) {
    const header = req.headers.cookie;
    if (!header) return null;
    for (const part of header.split(';')) {
        const [k, ...v] = part.trim().split('=');
        if (k === name) return decodeURIComponent(v.join('='));
    }
    return null;
}

/** Kiểm tra người dùng đã đăng nhập chưa */
function isAuthenticated(req) {
    return isValidSession(getCookie(req, SESSION_COOKIE));
}

/** Gửi file tĩnh từ thư mục gốc */
function serveStatic(res, filePath, cacheControl) {
    fs.readFile(filePath, (err, data) => {
        if (err) {
            sendText(res, 404, '404 - Không tìm thấy');
            return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Content-Length': data.length,
            'Cache-Control': cacheControl || 'no-cache'
        });
        res.end(data);
    });
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/** POST /cai-dat/api/login */
async function handleLogin(req, res) {
    let body;
    try {
        body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8'));
    } catch (e) {
        sendJson(res, 400, { ok: false, error: 'Dữ liệu gửi lên không hợp lệ' });
        return;
    }

    const input = typeof body.password === 'string' ? body.password.trim() : '';

    if (!input) {
        sendJson(res, 400, { ok: false, error: 'Vui lòng nhập mật khẩu' });
        return;
    }

    if (!safeCompare(input, PASSWORD)) {
        // Trì hoãn nhẹ để chống dò mật khẩu liên tục
        await new Promise(r => setTimeout(r, 400));
        sendJson(res, 401, { ok: false, error: 'Mật khẩu không đúng' });
        return;
    }

    const token = createSession();
    res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}`,
        'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({ ok: true, message: 'Đăng nhập thành công' }));
}

/** POST /cai-dat/api/logout */
function handleLogout(req, res) {
    const token = getCookie(req, SESSION_COOKIE);
    if (token) sessions.delete(token);
    res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Set-Cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
        'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({ ok: true }));
}

/** GET /cai-dat/api/status */
function handleStatus(req, res) {
    const file = findUploadedAvatar();
    sendJson(res, 200, {
        ok: true,
        authenticated: isAuthenticated(req),
        hasCustomAvatar: !!file,
        avatarUrl: currentAvatarUrl(),
        defaultAvatarUrl: '/avatar.svg'
    });
}

/** POST /cai-dat/api/avatar  (upload ảnh đại diện mới) */
async function handleAvatarUpload(req, res) {
    if (!isAuthenticated(req)) {
        sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập' });
        return;
    }

    let body;
    try {
        body = JSON.parse((await readBody(req)).toString('utf8'));
    } catch (e) {
        sendJson(res, 400, { ok: false, error: 'Dữ liệu tải lên không hợp lệ' });
        return;
    }

    const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
    const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/s);

    if (!match) {
        sendJson(res, 400, { ok: false, error: 'Định dạng ảnh không hợp lệ' });
        return;
    }

    const mime = match[1].toLowerCase();
    const ext = ALLOWED_MIME[mime];

    if (!ext) {
        sendJson(res, 400, {
            ok: false,
            error: 'Định dạng không được hỗ trợ (chỉ nhận PNG, JPG, WEBP, GIF, SVG)'
        });
        return;
    }

    let buffer;
    try {
        buffer = Buffer.from(match[2], 'base64');
    } catch (e) {
        sendJson(res, 400, { ok: false, error: 'Không đọc được dữ liệu ảnh' });
        return;
    }

    if (buffer.length === 0) {
        sendJson(res, 400, { ok: false, error: 'Tệp ảnh rỗng' });
        return;
    }

    if (buffer.length > MAX_UPLOAD) {
        sendJson(res, 413, { ok: false, error: 'Ảnh vượt quá 10 MB' });
        return;
    }

    // Kiểm tra chữ ký file để chắc chắn là ảnh thật
    const isValidImage =
        (mime === 'image/png' && buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) ||
        (mime === 'image/jpeg' && buffer[0] === 0xFF && buffer[1] === 0xD8) ||
        (mime === 'image/gif' && buffer.slice(0, 3).toString('latin1') === 'GIF') ||
        (mime === 'image/webp' && buffer.slice(0, 4).toString('latin1') === 'RIFF' && buffer.slice(8, 12).toString('latin1') === 'WEBP') ||
        (mime === 'image/svg+xml' && buffer.slice(0, 200).toString('utf8').trim().startsWith('<svg'));

    if (!isValidImage) {
        sendJson(res, 400, { ok: false, error: 'Nội dung tệp không phải là ảnh hợp lệ' });
        return;
    }

    // Xoá các ảnh avatar cũ, ghi ảnh mới
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    try {
        fs.readdirSync(UPLOAD_DIR).forEach(f => {
            if (/^avatar\.(png|jpe?g|webp|svg|gif)$/i.test(f)) {
                fs.unlinkSync(path.join(UPLOAD_DIR, f));
            }
        });
    } catch (e) { /* bỏ qua */ }

    const target = path.join(UPLOAD_DIR, 'avatar' + ext);
    fs.writeFileSync(target, buffer);

    console.log(`[${new Date().toLocaleString('vi-VN')}] Đã cập nhật ảnh đại diện -> ${path.relative(ROOT, target)} (${buffer.length} bytes)`);

    sendJson(res, 200, {
        ok: true,
        message: 'Ảnh đại diện đã được cập nhật',
        avatarUrl: currentAvatarUrl()
    });
}

/** POST /cai-dat/api/avatar/reset  (xóa ảnh upload, dùng lại avatar mặc định) */
function handleAvatarReset(req, res) {
    if (!isAuthenticated(req)) {
        sendJson(res, 401, { ok: false, error: 'Chưa đăng nhập' });
        return;
    }

    try {
        fs.readdirSync(UPLOAD_DIR).forEach(f => {
            if (/^avatar\.(png|jpe?g|webp|svg|gif)$/i.test(f)) {
                fs.unlinkSync(path.join(UPLOAD_DIR, f));
            }
        });
    } catch (e) { /* bỏ qua */ }

    sendJson(res, 200, { ok: true, message: 'Đã khôi phục ảnh mặc định', avatarUrl: '/avatar.svg' });
}

// ---------------------------------------------------------------------------
// ROUTER
// ---------------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(url.pathname);

    try {
        // ---------------- API ----------------
        if (pathname === '/cai-dat/api/login' && req.method === 'POST') {
            return await handleLogin(req, res);
        }
        if (pathname === '/cai-dat/api/logout' && req.method === 'POST') {
            return handleLogout(req, res);
        }
        if (pathname === '/cai-dat/api/status' && req.method === 'GET') {
            return handleStatus(req, res);
        }
        if (pathname === '/cai-dat/api/avatar' && req.method === 'POST') {
            return await handleAvatarUpload(req, res);
        }
        if (pathname === '/cai-dat/api/avatar/reset' && req.method === 'POST') {
            return handleAvatarReset(req, res);
        }

        // ---------------- Trang cài đặt ----------------
        if (pathname === '/cai-dat' || pathname === '/cai-dat/' || pathname === '/cai-dat/index.html') {
            return serveStatic(res, path.join(ROOT, 'cai-dat.html'), 'no-store');
        }

        // ---------------- Ảnh đại diện đã upload ----------------
        if (pathname.startsWith('/uploads/')) {
            const name = path.basename(pathname);
            const file = path.join(UPLOAD_DIR, name);
            // Chỉ cho phép đúng file avatar hiện tại
            if (findUploadedAvatar() && path.resolve(file) === path.resolve(findUploadedAvatar())) {
                return serveStatic(res, file, 'public, max-age=300');
            }
            return sendText(res, 404, '404 - Không tìm thấy');
        }

        // ---------------- API công khai: ảnh đại diện hiện tại ----------------
        if (pathname === '/api/avatar') {
            return sendJson(res, 200, { avatarUrl: currentAvatarUrl() });
        }

        // ---------------- Trang chủ ----------------
        if (pathname === '/' || pathname === '/index.html') {
            return serveStatic(res, path.join(ROOT, 'index.html'), 'no-cache');
        }

        // ---------------- File tĩnh khác ----------------
        const safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
        const filePath = path.join(ROOT, safePath);

        // Chặn truy cập ra ngoài thư mục dự án
        if (!filePath.startsWith(ROOT)) {
            return sendText(res, 403, '403 - Bị chặn');
        }
        // Chặn đọc file nhạy cảm
        if (path.basename(filePath) === '.env' || path.basename(filePath) === '.gitignore') {
            return sendText(res, 403, '403 - Bị chặn');
        }
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            return serveStatic(res, filePath);
        }

        // 404
        return sendText(res, 404, '404 - Không tìm thấy');

    } catch (err) {
        console.error('[LỖI SERVER]', err);
        sendText(res, 500, '500 - Lỗi máy chủ');
    }
});

server.listen(PORT, HOST, () => {
    console.log('=========================================================');
    console.log('  WEBCV - Đang chạy');
    console.log('=========================================================');
    console.log(`  Trang chủ    : http://localhost:${PORT}/`);
    console.log(`  Cài đặt     : http://localhost:${PORT}/cai-dat`);
    console.log(`  Mật khẩu    : đọc từ .env (đã nạp thành công)`);
    console.log(`  Thư mục ảnh : ${path.relative(ROOT, UPLOAD_DIR) || 'uploads'}/`);
    console.log('=========================================================');
});

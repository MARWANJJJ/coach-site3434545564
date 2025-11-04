// ==== server.js - النسخة المحسّنة لـ Vercel (محدثة) ====
const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config();

const app = express();

// ===== Middleware =====
app.use(cors({
    origin: process.env.NODE_ENV === 'production' 
        ? [process.env.FRONTEND_URL] 
        : ['http://localhost:3000', 'http://localhost:5000'],
    credentials: true
}));

// ✅ Fix UTF-8 Encoding للعربية
app.use(express.json({ 
    limit: '50mb',
    charset: 'utf-8'
}));
app.use(express.urlencoded({ 
    limit: '50mb', 
    extended: true,
    charset: 'utf-8'
}));

// تعيين UTF-8 للـ response
app.set('charset', 'utf-8');

// ===== اتصال قاعدة البيانات =====
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

pool.on('error', (err) => {
    console.error('❌ Pool Error:', err);
});

// ===== Middleware للمصادقة =====
function authMiddleware(req, res, next) {
    // إذا كان الطلب POST للـ /api/orders وليس من الأدمن، خليه يمر
    if (req.method === 'POST' && req.path === '/api/orders') {
        return next();
    }

    // إذا كان الطلب GET للـ /health، خليه يمر
    if (req.path === '/health') {
        return next();
    }

    // باقي الطلبات تحتاج مصادقة
    const password = req.headers['x-admin-password'] || req.query.password;
    
    if (!password || password !== process.env.ADMIN_PASSWORD) {
        return res.status(401).json({ error: 'غير مصرح - كلمة المرور غير صحيحة' });
    }

    next();
}

app.use(authMiddleware);

// ===== إنشاء الجداول =====
async function initDB() {
    try {
        // حذف الجدول القديم إذا كان موجوداً (فقط في بيئة التطوير)
        if (process.env.NODE_ENV !== 'production') {
            await pool.query(`DROP TABLE IF EXISTS orders CASCADE`);
        }
        
        // إنشاء الجدول الجديد مع تحديد الـ encoding بشكل صحيح
        await pool.query(`
            CREATE TABLE IF NOT EXISTS orders (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                phone VARCHAR(20) NOT NULL,
                email VARCHAR(255),
                package VARCHAR(255) NOT NULL,
                price DECIMAL(10, 2) NOT NULL,
                goal VARCHAR(255),
                weight DECIMAL(5, 2),
                height INT,
                work_nature TEXT,
                training_days VARCHAR(50),
                medical_conditions TEXT,
                image_body BYTEA,
                image_payment BYTEA,
                inbody_image BYTEA,
                status VARCHAR(50) DEFAULT 'جديد',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('✅ جداول قاعدة البيانات جاهزة');
    } catch (err) {
        console.error('❌ خطأ في إنشاء الجداول:', err.message);
    }
}

initDB();

// ===== دوال التحويل =====

function base64ToBuffer(base64String) {
    try {
        if (!base64String) {
            return null;
        }

        if (typeof base64String !== 'string') {
            return null;
        }

        if (base64String.trim().length === 0) {
            return null;
        }

        let base64Data = base64String.includes(',') 
            ? base64String.split(',')[1] 
            : base64String;

        if (!base64Data || base64Data.trim().length === 0) {
            return null;
        }

        const trimmedData = base64Data.trim();
        const buffer = Buffer.from(trimmedData, 'base64');

        if (!buffer || buffer.length === 0) {
            return null;
        }

        console.log(`✅ تم تحويل Base64 إلى Buffer (${buffer.length} bytes)`);
        return buffer;

    } catch (err) {
        console.error('❌ خطأ في تحويل Base64:', err.message);
        return null;
    }
}

function bufferToBase64(buffer) {
    if (!buffer) return null;
    try {
        const base64 = buffer.toString('base64');
        return `data:image/jpeg;base64,${base64}`;
    } catch (err) {
        console.error('❌ خطأ في تحويل Buffer:', err.message);
        return null;
    }
}

// ===== ROUTES =====

// Health Check
app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        message: '✅ السيرفر يعمل بشكل صحيح',
        timestamp: new Date().toISOString()
    });
});

// ===== ORDERS ENDPOINTS =====

// POST: إضافة طلب جديد
app.post('/api/orders', async (req, res) => {
    try {
        const {
            name, phone, email, package: pkg, price, goal,
            weight, height, work_nature, training_days, medical_conditions,
            image_body, image_payment, inbody_image, status
        } = req.body;

        // Validation
        if (!name || !phone || !pkg || !price) {
            return res.status(400).json({ error: 'البيانات المطلوبة غير مكتملة' });
        }

        // تحويل Base64 إلى Buffer
        let imageBodyBuffer = null;
        let imagePaymentBuffer = null;
        let inbodyImageBuffer = null;

        try {
            imageBodyBuffer = base64ToBuffer(image_body);
            imagePaymentBuffer = base64ToBuffer(image_payment);
            inbodyImageBuffer = base64ToBuffer(inbody_image);
        } catch (convErr) {
            console.error('❌ خطأ في تحويل الصور:', convErr.message);
        }

        const query = `
            INSERT INTO orders (
                name, phone, email, package, price, goal,
                weight, height, work_nature, training_days, medical_conditions,
                image_body, image_payment, inbody_image, status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            RETURNING id, name, phone, email, package, price, goal, weight, height,
                      work_nature, training_days, medical_conditions, status, 
                      created_at, updated_at
        `;

        const result = await pool.query(query, [
            name, 
            phone, 
            email || null, 
            pkg, 
            parseFloat(price) || 0, 
            goal || null,
            weight ? parseFloat(weight) : null, 
            height ? parseInt(height) : null, 
            work_nature || null, 
            training_days || null, 
            medical_conditions || 'لا توجد',
            imageBodyBuffer, 
            imagePaymentBuffer, 
            inbodyImageBuffer, 
            status || 'جديد'
        ]);

        const order = result.rows[0];
        console.log(`✅ تم حفظ الطلب رقم: ${order.id} من ${name}`);

        res.status(201).json({ 
            success: true, 
            message: '✅ تم استقبال طلبك بنجاح',
            order: order
        });
    } catch (err) {
        console.error('❌ خطأ في حفظ الطلب:', err.message);
        res.status(500).json({ error: 'خطأ في حفظ الطلب: ' + err.message });
    }
});

// GET: جميع الطلبات
app.get('/api/orders', async (req, res) => {
    try {
        const { status, limit = 100, offset = 0 } = req.query;

        let query = `
            SELECT id, name, phone, email, package, price, goal,
                   weight, height, work_nature, training_days, medical_conditions,
                   status, created_at, updated_at
            FROM orders
        `;

        if (status) {
            query += ` WHERE status = '${status}'`;
        }

        query += ` ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`;

        const result = await pool.query(query);
        
        console.log(`✅ تم جلب ${result.rows.length} طلب`);
        res.json(result.rows);
    } catch (err) {
        console.error('❌ خطأ في جلب الطلبات:', err);
        res.status(500).json({ error: 'خطأ في جلب الطلبات' });
    }
});

// GET: طلب واحد مع الصور
app.get('/api/orders/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        if (isNaN(id)) {
            return res.status(400).json({ error: 'معرّف الطلب غير صحيح' });
        }

        const result = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
        
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'الطلب غير موجود' });
        }

        const order = result.rows[0];

        const orderWithImages = {
            ...order,
            image_body: bufferToBase64(order.image_body),
            image_payment: bufferToBase64(order.image_payment),
            inbody_image: bufferToBase64(order.inbody_image)
        };

        console.log(`✅ تم جلب تفاصيل الطلب رقم: ${id}`);
        res.json(orderWithImages);
    } catch (err) {
        console.error('❌ خطأ في جلب الطلب:', err);
        res.status(500).json({ error: 'خطأ في جلب الطلب' });
    }
});

// PUT: تحديث حالة الطلب
app.put('/api/orders/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!status) {
            return res.status(400).json({ error: 'الحالة مطلوبة' });
        }

        const validStatuses = ['جديد', 'معالج', 'مكتمل'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ error: 'حالة غير صحيحة' });
        }

        const result = await pool.query(
            'UPDATE orders SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
            [status, id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'الطلب غير موجود' });
        }

        console.log(`✅ تم تحديث حالة الطلب رقم: ${id} إلى: ${status}`);
        res.json(result.rows[0]);
    } catch (err) {
        console.error('❌ خطأ في تحديث الطلب:', err);
        res.status(500).json({ error: 'خطأ في تحديث الطلب' });
    }
});

// DELETE: حذف طلب
app.delete('/api/orders/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const checkResult = await pool.query('SELECT id FROM orders WHERE id = $1', [id]);
        if (checkResult.rows.length === 0) {
            return res.status(404).json({ error: 'الطلب غير موجود' });
        }

        await pool.query('DELETE FROM orders WHERE id = $1', [id]);
        
        console.log(`✅ تم حذف الطلب رقم: ${id}`);
        res.json({ success: true, message: '✅ تم حذف الطلب بنجاح' });
    } catch (err) {
        console.error('❌ خطأ في حذف الطلب:', err);
        res.status(500).json({ error: 'خطأ في حذف الطلب' });
    }
});

// ===== STATS ENDPOINT =====

// GET: الإحصائيات
app.get('/api/stats', async (req, res) => {
    try {
        const totalOrders = await pool.query('SELECT COUNT(*) as count FROM orders');
        const totalRevenue = await pool.query('SELECT SUM(price) as sum FROM orders');
        const newOrders = await pool.query("SELECT COUNT(*) as count FROM orders WHERE status = 'جديد'");
        const processingOrders = await pool.query("SELECT COUNT(*) as count FROM orders WHERE status = 'معالج'");
        const completedOrders = await pool.query("SELECT COUNT(*) as count FROM orders WHERE status = 'مكتمل'");

        res.json({
            totalOrders: parseInt(totalOrders.rows[0].count),
            totalRevenue: parseFloat(totalRevenue.rows[0].sum) || 0,
            newOrders: parseInt(newOrders.rows[0].count),
            processingOrders: parseInt(processingOrders.rows[0].count),
            completedOrders: parseInt(completedOrders.rows[0].count)
        });
    } catch (err) {
        console.error('❌ خطأ في جلب الإحصائيات:', err);
        res.status(500).json({ error: 'خطأ في جلب الإحصائيات' });
    }
});

// ===== CATCH-ALL ROUTES =====

// معالجة الأخطاء العامة
app.use((err, req, res, next) => {
    console.error('❌ خطأ عام:', err);
    res.status(500).json({ error: 'حدث خطأ في السيرفر' });
});

// المسار غير الموجود
app.use((req, res) => {
    console.warn(`⚠️ محاولة الوصول لمسار غير موجود: ${req.method} ${req.path}`);
    res.status(404).json({ error: 'المسار غير موجود' });
});

// ===== SERVER EXPORT =====
module.exports = app;

// للتشغيل المحلي
if (require.main === module) {
    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => {
        console.log(`✅ السيرفر يعمل على المنفذ ${PORT}`);
    });
}
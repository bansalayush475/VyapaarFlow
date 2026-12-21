import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const supabaseUrl = process.env.SUPABASE_URL?.trim() || '';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

const isConfigured = (val: string, placeholder: string) =>
  Boolean(val && !val.includes(placeholder));

const hasSupabase =
  isConfigured(supabaseUrl, 'YOUR_PROJECT') &&
  (isConfigured(supabaseAnonKey, 'YOUR_SUPABASE') || isConfigured(supabaseServiceKey, 'KEEP_THIS_SECRET'));

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'VyapaarFlow API',
    supabaseConfigured: hasSupabase,
    time: new Date().toISOString(),
  });
});

app.get('/api/v1', (_req: Request, res: Response) => {
  res.json({
    name: 'VyapaarFlow API',
    version: '1.1.0',
    status: 'ready',
    endpoints: ['/health', '/api/v1/shop/overview'],
  });
});

app.get('/api/v1/shop/overview', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer access token.' });
    return;
  }
  if (!isConfigured(supabaseUrl, 'YOUR_PROJECT') || !isConfigured(supabaseAnonKey, 'YOUR_SUPABASE')) {
    res.status(503).json({ error: 'Supabase URL or anon key is not configured on backend.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const scopedClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: userData, error: userErr } = await scopedClient.auth.getUser(token);
  if (userErr || !userData.user) {
    res.status(401).json({ error: 'Invalid or expired shop session token.' });
    return;
  }

  const shopId = userData.user.id;
  const [shopRes, prodCount, custCount, saleCount] = await Promise.all([
    scopedClient.from('shops').select('business_name, pan, gstin, phone').eq('shop_id', shopId).maybeSingle(),
    scopedClient.from('products').select('id', { count: 'exact', head: true }).eq('shop_id', shopId).is('deleted_at', null),
    scopedClient.from('customers').select('id', { count: 'exact', head: true }).eq('shop_id', shopId).is('deleted_at', null),
    scopedClient.from('sales').select('id', { count: 'exact', head: true }).eq('shop_id', shopId),
  ]);

  res.json({
    shopId,
    shop: shopRes.data ?? null,
    counts: {
      products: prodCount.count ?? 0,
      customers: custCount.count ?? 0,
      sales: saleCount.count ?? 0,
    },
  });
});

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`VyapaarFlow API listening on ${port}`);
});

/**
 * Cloudflare Worker for wildcard subdomain routing + Clerk webhooks
 * Handles:
 * - Proxying *.mixtape.computer to Pages
 * - Clerk webhook events (user signup tracking)
 * - Admin API for tenant data
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const hostname = url.hostname;
    const pathname = url.pathname;

    // Handle API routes
    if (pathname.startsWith('/api/')) {
      return handleAPI(request, env, pathname);
    }

    // Handle Clerk webhooks
    if (pathname === '/webhooks/clerk') {
      return handleClerkWebhook(request, env);
    }

    // Proxy to Pages
    return proxyToPages(request, env, hostname);
  }
};

/**
 * Handle API requests
 */
async function handleAPI(request, env, pathname) {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };

  // Handle CORS preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // GET /api/tenants - List all tenants (for admin)
  if (pathname === '/api/tenants' && request.method === 'GET') {
    try {
      const tenants = await getTenants(env);
      return new Response(JSON.stringify({ tenants }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
  }

  // GET /api/stats - Get aggregate stats (for admin)
  if (pathname === '/api/stats' && request.method === 'GET') {
    try {
      const stats = await getStats(env);
      return new Response(JSON.stringify(stats), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
  }

  // POST /api/tenants/register - Register a tenant (called from app)
  if (pathname === '/api/tenants/register' && request.method === 'POST') {
    try {
      const body = await request.json();
      const tenant = await registerTenant(env, body);
      return new Response(JSON.stringify({ tenant }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
  }

  return new Response('Not Found', { status: 404, headers: corsHeaders });
}

/**
 * Handle Clerk webhook events
 */
async function handleClerkWebhook(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const payload = await request.json();
    const eventType = payload.type;

    console.log(`Clerk webhook received: ${eventType}`);

    switch (eventType) {
      // User events
      case 'user.created':
        await handleUserCreated(env, payload.data);
        break;
      case 'session.created':
        await handleSessionCreated(env, payload.data);
        break;
      case 'user.deleted':
        await handleUserDeleted(env, payload.data);
        break;

      // Billing events
      case 'subscription.created':
        await handleSubscriptionCreated(env, payload.data);
        break;
      case 'subscription.updated':
        await handleSubscriptionUpdated(env, payload.data);
        break;
      case 'subscription.canceled':
        await handleSubscriptionCanceled(env, payload.data);
        break;
      case 'invoice.paid':
        await handleInvoicePaid(env, payload.data);
        break;
      case 'invoice.payment_failed':
        await handleInvoicePaymentFailed(env, payload.data);
        break;
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Webhook error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

/**
 * Handle user.created event
 */
async function handleUserCreated(env, userData) {
  const user = {
    id: userData.id,
    email: userData.email_addresses?.[0]?.email_address || null,
    firstName: userData.first_name,
    lastName: userData.last_name,
    createdAt: userData.created_at,
    imageUrl: userData.image_url
  };

  // Store user in KV
  await env.TENANTS.put(`user:${user.id}`, JSON.stringify(user));

  // Update user count
  const countStr = await env.TENANTS.get('stats:userCount') || '0';
  await env.TENANTS.put('stats:userCount', String(parseInt(countStr) + 1));

  console.log(`User created: ${user.id}`);
}

/**
 * Handle session.created event - track which subdomain they're using
 */
async function handleSessionCreated(env, sessionData) {
  // Session data includes the user and potentially custom claims
  const userId = sessionData.user_id;

  // We could track active sessions here if needed
  console.log(`Session created for user: ${userId}`);
}

/**
 * Handle user.deleted event
 */
async function handleUserDeleted(env, userData) {
  await env.TENANTS.delete(`user:${userData.id}`);

  // Update user count
  const countStr = await env.TENANTS.get('stats:userCount') || '1';
  await env.TENANTS.put('stats:userCount', String(Math.max(0, parseInt(countStr) - 1)));

  console.log(`User deleted: ${userData.id}`);
}

/**
 * Handle subscription.created event
 */
async function handleSubscriptionCreated(env, subscriptionData) {
  const userId = subscriptionData.user_id || subscriptionData.subscriber_id;
  const subscription = {
    id: subscriptionData.id,
    status: subscriptionData.status || 'active',
    planId: subscriptionData.plan_id,
    billingPeriod: subscriptionData.billing_period || 'monthly',
    amount: subscriptionData.amount,
    createdAt: subscriptionData.created_at || Date.now(),
    currentPeriodEnd: subscriptionData.current_period_end
  };

  // Store subscription
  await env.TENANTS.put(`subscription:${userId}`, JSON.stringify(subscription));

  // Update tenant's subscription status
  await updateTenantSubscriptionStatus(env, userId, 'active', subscription.billingPeriod);

  // Update subscriber count
  const countStr = await env.TENANTS.get('stats:subscriberCount') || '0';
  await env.TENANTS.put('stats:subscriberCount', String(parseInt(countStr) + 1));

  // Update MRR
  await updateMRR(env);

  console.log(`Subscription created for user: ${userId}`);
}

/**
 * Handle subscription.updated event
 */
async function handleSubscriptionUpdated(env, subscriptionData) {
  const userId = subscriptionData.user_id || subscriptionData.subscriber_id;
  const existingStr = await env.TENANTS.get(`subscription:${userId}`);
  const existing = existingStr ? JSON.parse(existingStr) : {};

  const subscription = {
    ...existing,
    id: subscriptionData.id,
    status: subscriptionData.status,
    planId: subscriptionData.plan_id,
    billingPeriod: subscriptionData.billing_period || existing.billingPeriod,
    amount: subscriptionData.amount,
    updatedAt: Date.now(),
    currentPeriodEnd: subscriptionData.current_period_end
  };

  await env.TENANTS.put(`subscription:${userId}`, JSON.stringify(subscription));

  // Update tenant status based on subscription status
  const tenantStatus = subscription.status === 'active' ? 'active' :
                       subscription.status === 'past_due' ? 'past_due' : 'canceled';
  await updateTenantSubscriptionStatus(env, userId, tenantStatus, subscription.billingPeriod);

  await updateMRR(env);

  console.log(`Subscription updated for user: ${userId}, status: ${subscription.status}`);
}

/**
 * Handle subscription.canceled event
 */
async function handleSubscriptionCanceled(env, subscriptionData) {
  const userId = subscriptionData.user_id || subscriptionData.subscriber_id;

  // Update subscription status
  const existingStr = await env.TENANTS.get(`subscription:${userId}`);
  if (existingStr) {
    const subscription = JSON.parse(existingStr);
    subscription.status = 'canceled';
    subscription.canceledAt = Date.now();
    await env.TENANTS.put(`subscription:${userId}`, JSON.stringify(subscription));
  }

  // Update tenant status
  await updateTenantSubscriptionStatus(env, userId, 'canceled');

  // Update subscriber count
  const countStr = await env.TENANTS.get('stats:subscriberCount') || '1';
  await env.TENANTS.put('stats:subscriberCount', String(Math.max(0, parseInt(countStr) - 1)));

  await updateMRR(env);

  console.log(`Subscription canceled for user: ${userId}`);
}

/**
 * Handle invoice.paid event
 */
async function handleInvoicePaid(env, invoiceData) {
  const userId = invoiceData.user_id || invoiceData.subscriber_id;

  // Store invoice record
  const invoice = {
    id: invoiceData.id,
    userId,
    amount: invoiceData.amount_paid || invoiceData.total,
    currency: invoiceData.currency || 'usd',
    paidAt: invoiceData.paid_at || Date.now(),
    status: 'paid'
  };

  await env.TENANTS.put(`invoice:${invoice.id}`, JSON.stringify(invoice));

  // Add to revenue tracking
  const monthKey = new Date().toISOString().slice(0, 7); // YYYY-MM
  const revenueStr = await env.TENANTS.get(`revenue:${monthKey}`) || '0';
  const newRevenue = parseInt(revenueStr) + (invoice.amount || 0);
  await env.TENANTS.put(`revenue:${monthKey}`, String(newRevenue));

  console.log(`Invoice paid: ${invoice.id}, amount: ${invoice.amount}`);
}

/**
 * Handle invoice.payment_failed event
 */
async function handleInvoicePaymentFailed(env, invoiceData) {
  const userId = invoiceData.user_id || invoiceData.subscriber_id;

  // Update tenant to past_due
  await updateTenantSubscriptionStatus(env, userId, 'past_due');

  console.log(`Payment failed for user: ${userId}`);
}

/**
 * Update tenant's subscription status
 */
async function updateTenantSubscriptionStatus(env, userId, status, billingPeriod = null) {
  // Find tenant by userId
  const listStr = await env.TENANTS.get('tenants:list') || '[]';
  const subdomains = JSON.parse(listStr);

  for (const subdomain of subdomains) {
    const tenantStr = await env.TENANTS.get(`tenant:${subdomain}`);
    if (tenantStr) {
      const tenant = JSON.parse(tenantStr);
      if (tenant.userId === userId) {
        tenant.subscriptionStatus = status;
        if (billingPeriod) tenant.billingPeriod = billingPeriod;
        tenant.subscriptionUpdatedAt = Date.now();
        await env.TENANTS.put(`tenant:${subdomain}`, JSON.stringify(tenant));
        console.log(`Updated tenant ${subdomain} subscription status to: ${status}`);
        break;
      }
    }
  }
}

/**
 * Update MRR calculation
 */
async function updateMRR(env) {
  const listStr = await env.TENANTS.get('tenants:list') || '[]';
  const subdomains = JSON.parse(listStr);

  let mrr = 0;
  const monthlyPrice = 5; // CONFIG.pricing.monthly
  const yearlyPrice = 50; // CONFIG.pricing.yearly

  for (const subdomain of subdomains) {
    const tenantStr = await env.TENANTS.get(`tenant:${subdomain}`);
    if (tenantStr) {
      const tenant = JSON.parse(tenantStr);
      if (tenant.subscriptionStatus === 'active') {
        if (tenant.billingPeriod === 'yearly') {
          mrr += yearlyPrice / 12; // Convert yearly to monthly
        } else {
          mrr += monthlyPrice;
        }
      }
    }
  }

  await env.TENANTS.put('stats:mrr', String(Math.round(mrr * 100) / 100));
}

/**
 * Register a tenant (called from the app when user claims a subdomain)
 */
async function registerTenant(env, data) {
  const { subdomain, userId, email } = data;

  if (!subdomain || !userId) {
    throw new Error('Missing required fields: subdomain, userId');
  }

  const tenant = {
    subdomain,
    userId,
    email: email || null,
    createdAt: Date.now(),
    status: 'active'
  };

  // Store tenant by subdomain
  await env.TENANTS.put(`tenant:${subdomain}`, JSON.stringify(tenant));

  // Add to tenant list
  const listStr = await env.TENANTS.get('tenants:list') || '[]';
  const list = JSON.parse(listStr);
  if (!list.includes(subdomain)) {
    list.push(subdomain);
    await env.TENANTS.put('tenants:list', JSON.stringify(list));
  }

  // Update tenant count
  const countStr = await env.TENANTS.get('stats:tenantCount') || '0';
  await env.TENANTS.put('stats:tenantCount', String(parseInt(countStr) + 1));

  console.log(`Tenant registered: ${subdomain} by ${userId}`);
  return tenant;
}

/**
 * Get all tenants
 */
async function getTenants(env) {
  const listStr = await env.TENANTS.get('tenants:list') || '[]';
  const subdomains = JSON.parse(listStr);

  const tenants = await Promise.all(
    subdomains.map(async (subdomain) => {
      const tenantStr = await env.TENANTS.get(`tenant:${subdomain}`);
      return tenantStr ? JSON.parse(tenantStr) : null;
    })
  );

  return tenants.filter(Boolean);
}

/**
 * Get aggregate stats
 */
async function getStats(env) {
  const [tenantCount, userCount, subscriberCount, mrr] = await Promise.all([
    env.TENANTS.get('stats:tenantCount'),
    env.TENANTS.get('stats:userCount'),
    env.TENANTS.get('stats:subscriberCount'),
    env.TENANTS.get('stats:mrr')
  ]);

  return {
    tenantCount: parseInt(tenantCount || '0'),
    userCount: parseInt(userCount || '0'),
    subscriberCount: parseInt(subscriberCount || '0'),
    mrr: parseFloat(mrr || '0')
  };
}

/**
 * Proxy request to Pages
 */
async function proxyToPages(request, env, hostname) {
  const pagesHostname = env.PAGES_HOSTNAME || 'mixtape-computer.pages.dev';
  const pagesUrl = new URL(request.url);
  pagesUrl.hostname = pagesHostname;

  const headers = new Headers(request.headers);
  headers.set('X-Original-Host', hostname);

  const response = await fetch(pagesUrl.toString(), {
    method: request.method,
    headers: headers,
    body: request.method !== 'GET' && request.method !== 'HEAD' ? request.body : undefined,
    redirect: 'manual'
  });

  const responseHeaders = new Headers(response.headers);
  responseHeaders.set('Access-Control-Allow-Origin', `https://${hostname}`);
  responseHeaders.set('Access-Control-Allow-Credentials', 'true');
  responseHeaders.set('X-Content-Type-Options', 'nosniff');
  responseHeaders.set('X-Frame-Options', 'SAMEORIGIN');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders
  });
}

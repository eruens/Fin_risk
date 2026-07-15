/**
 * Environment configuration for Financial Risk Analyzer
 */

/**
 * Whether synthetic financial/price fallback is allowed when upstream APIs fail.
 * ALLOW_MOCK_DATA=true|false overrides; otherwise mock is allowed only outside production.
 */
function allowMockFinancialFallback() {
  if (process.env.ALLOW_MOCK_DATA === 'true') return true;
  if (process.env.ALLOW_MOCK_DATA === 'false') return false;
  return (process.env.NODE_ENV || 'development') !== 'production';
}

function parseOriginList(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * CORS allowlist. In production with no CORS_ORIGIN, returns true so same-origin
 * monolith deploys (Railway/Vercel serving API + React from one host) work without extra config.
 */
function getCorsOrigins() {
  const isProd = (process.env.NODE_ENV || 'development') === 'production';
  if (!isProd) {
    return ['http://localhost:3000', 'http://localhost:3001'];
  }
  const origins = parseOriginList(process.env.CORS_ORIGIN || process.env.FRONTEND_URL);
  if (origins.length === 0) return true;
  return origins.length === 1 ? origins[0] : origins;
}

module.exports = {
  allowMockFinancialFallback,
  getCorsOrigins,

  // Server configuration
  port: process.env.PORT || 3001,
  nodeEnv: process.env.NODE_ENV || 'development',
  
  // API Keys
  openaiApiKey: process.env.OPENAI_API_KEY,
  alphaVantageApiKey: process.env.ALPHA_VANTAGE_API_KEY,
  finnhubApiKey: process.env.FINNHUB_API_KEY,
  
  // Rate limiting
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
  
  // Cache configuration
  cacheTtlSeconds: parseInt(process.env.CACHE_TTL_SECONDS) || 300, // 5 minutes
  
  // PDF generation
  puppeteerExecutablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
  
  // Frontend URL
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  
  // Validation
  isProduction: () => process.env.NODE_ENV === 'production',
  isDevelopment: () => process.env.NODE_ENV === 'development',
  
  // Required environment variables check
  validateEnvironment: () => {
    const required = [];
    const warnings = [];
    const prod = process.env.NODE_ENV === 'production';

    if (!process.env.OPENAI_API_KEY) {
      warnings.push('OPENAI_API_KEY not set - AI analysis will use fallback logic');
    }

    if (!process.env.ALPHA_VANTAGE_API_KEY) {
      warnings.push(
        'ALPHA_VANTAGE_API_KEY not set - Alpha Vantage path for statements/quotes will be unavailable'
      );
    }

    if (!process.env.FINANCIAL_MODELING_PREP_API_KEY) {
      warnings.push(
        'FINANCIAL_MODELING_PREP_API_KEY not set - Financial Modeling Prep will be skipped when selected or unavailable'
      );
    }

    if (prod && process.env.ALLOW_MOCK_DATA === 'true') {
      warnings.push(
        'ALLOW_MOCK_DATA=true in production: synthetic financial/price data may be used when providers fail'
      );
    }

    const mockAllowed = allowMockFinancialFallback();
    const hasEdgar =
      Boolean(process.env.SEC_EDGAR_USER_AGENT) &&
      !String(process.env.SEC_EDGAR_USER_AGENT).includes('yourdomain.com');

    if (prod && !hasEdgar) {
      required.push(
        'SEC_EDGAR_USER_AGENT must be set in production (format: "AppName contact@email") — primary US fundamentals source'
      );
    }

    if (prod && !mockAllowed) {
      const hasPaidFallback =
        Boolean(process.env.ALPHA_VANTAGE_API_KEY) ||
        Boolean(process.env.FINANCIAL_MODELING_PREP_API_KEY) ||
        Boolean(process.env.EODHD_API_TOKEN);
      if (!hasEdgar && !hasPaidFallback) {
        required.push(
          'Production with mock fallback disabled requires SEC_EDGAR_USER_AGENT and/or a fallback data key (ALPHA_VANTAGE_API_KEY, FINANCIAL_MODELING_PREP_API_KEY, EODHD_API_TOKEN)'
        );
      } else if (hasEdgar && !hasPaidFallback) {
        warnings.push(
          'No market-data API key set — US fundamentals use SEC EDGAR; stock prices/market cap may be limited without ALPHA_VANTAGE_API_KEY or FMP'
        );
      }
    }

    return {
      required,
      warnings,
      financialDataPolicy: {
        allowMockFallback: mockAllowed,
        nodeEnv: process.env.NODE_ENV || 'development'
      }
    };
  }
};
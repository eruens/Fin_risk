const express = require('express');
const multer = require('multer');
const csv = require('csv-parser');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

// Import services
const financialDataService = require('../services/financialDataService');
const secEdgar = require('../services/dataProviders/secEdgarProvider');
const eodhd = require('../services/dataProviders/eodhdProvider');
const { allowMockFinancialFallback } = require('../config/environment');
const ratioCalculatorService = require('../services/ratioCalculatorService');
const aiAnalysisService = require('../services/aiAnalysisService');
const privateCompanyService = require('../services/privateCompanyService');

const router = express.Router();

const VALID_USE_CASES = ['vendor', 'subsidiary', 'ma_private', 'investor'];

function normalizeUseCase(value) {
  return VALID_USE_CASES.includes(value) ? value : 'vendor';
}

// Configure multer for file uploads (serverless-compatible)
const upload = multer({
  storage: multer.memoryStorage(), // Use memory storage for serverless
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'text/csv' || (file.originalname || '').toLowerCase().endsWith('.csv')) {
      cb(null, true);
    } else {
      cb(new Error('Only CSV files are allowed'));
    }
  }
});

/**
 * POST /api/analysis/analyze
 * Main endpoint for financial analysis
 */
router.post('/analyze', async (req, res) => {
  const startTime = Date.now();
  
  try {
    const { companies } = req.body;
    const useCase = normalizeUseCase(req.body.useCase);
    
    if (!companies || !Array.isArray(companies) || companies.length === 0) {
      return res.status(400).json({
        error: 'Companies array is required',
        example: { companies: ['AAPL', 'MSFT', 'TSLA'], useCase: 'vendor' }
      });
    }

    if (companies.length > 50) {
      return res.status(400).json({
        error: 'Maximum 50 companies allowed per analysis'
      });
    }

    console.log(`Starting analysis for ${companies.length} companies (useCase: ${useCase}):`, companies);

    // Process companies in parallel with rate limiting
    const results = await processCompaniesInBatches(companies, 5, useCase); // 5 concurrent requests
    
    // Filter out failed analyses
    const successfulResults = results.filter(result => result.success);
    const failedCompanies = results.filter(result => !result.success);

    if (successfulResults.length === 0) {
      return res.status(400).json({
        error: 'Unable to analyze any of the provided companies',
        failedCompanies: failedCompanies.map(f => ({ 
          company: f.company, 
          error: f.error 
        }))
      });
    }

    // Generate portfolio-level analysis
    const portfolioAnalysis = await aiAnalysisService.generatePortfolioAnalysis(successfulResults, useCase);

    const processingTime = Date.now() - startTime;

    const response = {
      success: true,
      useCase,
      totalCompanies: companies.length,
      successfulAnalyses: successfulResults.length,
      failedAnalyses: failedCompanies.length,
      results: successfulResults,
      portfolioSummary: portfolioAnalysis,
      processingTime,
      timestamp: new Date().toISOString()
    };

    if (failedCompanies.length > 0) {
      response.warnings = failedCompanies.map(f => ({
        company: f.company,
        error: f.error
      }));
    }

    console.log(`Analysis completed in ${processingTime}ms. Success: ${successfulResults.length}, Failed: ${failedCompanies.length}`);
    
    res.json(response);

  } catch (error) {
    console.error('Analysis error:', error);
    res.status(500).json({
      error: 'Internal server error during analysis',
      message: process.env.NODE_ENV === 'development' ? error.message : 'An error occurred'
    });
  }
});

/**
 * POST /api/analysis/analyze-private
 * Analyze one or more PRIVATE companies from user-supplied financial statements.
 *
 * Body: {
 *   useCase?: 'vendor' | 'subsidiary' | 'ma_private' | 'investor',
 *   companies: [{
 *     name, industry?, sector?, companyType?, fiscalPeriodEnd?, currency?,
 *     financials: { totalRevenue, totalAssets, totalLiabilities, totalCurrentAssets,
 *                   totalCurrentLiabilities, totalShareholderEquity, ...optional fields }
 *   }]
 * }
 */
router.post('/analyze-private', async (req, res) => {
  const startTime = Date.now();

  try {
    const { companies } = req.body;
    const useCase = normalizeUseCase(req.body.useCase);

    if (!companies || !Array.isArray(companies) || companies.length === 0) {
      return res.status(400).json({
        error: 'Companies array is required',
        example: {
          useCase: 'vendor',
          companies: [{
            name: 'Acme Industrial GmbH',
            companyType: 'manufacturing',
            fiscalPeriodEnd: '2025-12-31',
            financials: {
              totalRevenue: 50000000,
              totalAssets: 40000000,
              totalLiabilities: 25000000,
              totalCurrentAssets: 18000000,
              totalCurrentLiabilities: 12000000,
              totalShareholderEquity: 15000000
            }
          }]
        }
      });
    }

    if (companies.length > 50) {
      return res.status(400).json({ error: 'Maximum 50 companies allowed per analysis' });
    }

    const results = [];
    for (const submission of companies) {
      try {
        results.push({ success: true, ...(await analyzePrivateCompany(submission, useCase)) });
      } catch (error) {
        results.push({
          success: false,
          company: submission?.name || 'Unnamed company',
          error: error.message,
          validationErrors: error.validationErrors || undefined
        });
      }
    }

    const successfulResults = results.filter((r) => r.success);
    const failedCompanies = results.filter((r) => !r.success);

    if (successfulResults.length === 0) {
      return res.status(400).json({
        error: 'Unable to analyze any of the provided companies',
        failedCompanies: failedCompanies.map((f) => ({
          company: f.company,
          error: f.error,
          validationErrors: f.validationErrors
        }))
      });
    }

    const portfolioAnalysis = await aiAnalysisService.generatePortfolioAnalysis(successfulResults, useCase);
    const processingTime = Date.now() - startTime;

    const response = {
      success: true,
      useCase,
      totalCompanies: companies.length,
      successfulAnalyses: successfulResults.length,
      failedAnalyses: failedCompanies.length,
      results: successfulResults,
      portfolioSummary: portfolioAnalysis,
      processingTime,
      timestamp: new Date().toISOString()
    };

    if (failedCompanies.length > 0) {
      response.warnings = failedCompanies.map((f) => ({ company: f.company, error: f.error }));
    }

    res.json(response);
  } catch (error) {
    console.error('Private analysis error:', error);
    res.status(500).json({
      error: 'Internal server error during private company analysis',
      message: process.env.NODE_ENV === 'development' ? error.message : 'An error occurred'
    });
  }
});

/**
 * GET /api/analysis/private-schema
 * Field schema for the private-company input form / CSV template.
 */
router.get('/private-schema', (req, res) => {
  res.json({
    success: true,
    schema: privateCompanyService.getFieldSchema(),
    notes: [
      'All monetary figures must be in whole currency units (not thousands or millions).',
      'Required fields enable the Altman Z\' / Z\'\' book-equity variants and core ratios.',
      'Providing optional fields (especially retained earnings, EBIT, and operating cash flow) materially improves confidence.'
    ]
  });
});

/**
 * POST /api/analysis/upload
 * Upload CSV file for batch analysis
 */
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'No file uploaded',
        message: 'Please upload a CSV file containing company names or tickers'
      });
    }

    const companies = await parseCSVFile(req.file.buffer);

    if (companies.length === 0) {
      return res.status(400).json({
        error: 'No valid companies found in CSV file',
        message: 'Please ensure your CSV file contains company names or ticker symbols'
      });
    }

    if (companies.length > 50) {
      return res.status(400).json({
        error: `Too many companies (${companies.length}). Maximum 50 allowed.`,
        preview: companies.slice(0, 10)
      });
    }

    res.json({
      success: true,
      companies,
      count: companies.length,
      message: `Successfully parsed ${companies.length} companies from CSV file`
    });

  } catch (error) {
    console.error('CSV upload error:', error);
    
    // Clean up file if it exists
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    res.status(500).json({
      error: 'Failed to process CSV file',
      message: error.message
    });
  }
});

/**
 * GET /api/analysis/progress/:id
 * Get analysis progress (for future long-running analyses)
 */
router.get('/progress/:id', (req, res) => {
  // Placeholder for future implementation of long-running analyses
  res.json({
    id: req.params.id,
    status: 'completed',
    progress: 100,
    message: 'Analysis completed'
  });
});

/**
 * Process companies in batches to avoid overwhelming APIs
 */
async function processCompaniesInBatches(companies, batchSize = 5, useCase = 'vendor') {
  const results = [];
  
  for (let i = 0; i < companies.length; i += batchSize) {
    const batch = companies.slice(i, i + batchSize);
    console.log(`Processing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(companies.length / batchSize)}: ${batch.join(', ')}`);
    
    const batchPromises = batch.map(company => analyzeCompany(company, useCase));
    const batchResults = await Promise.allSettled(batchPromises);
    
    batchResults.forEach((result, index) => {
      const company = batch[index];
      if (result.status === 'fulfilled') {
        results.push({
          success: true,
          company,
          ...result.value
        });
      } else {
        console.error(`Failed to analyze ${company}:`, result.reason);
        results.push({
          success: false,
          company,
          error: result.reason.message || 'Analysis failed'
        });
      }
    });

    // Add small delay between batches to be respectful to APIs
    if (i + batchSize < companies.length) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  return results;
}

/**
 * Reject synthetic/mock data when ALLOW_MOCK_DATA=false.
 */
function rejectSyntheticData(financials, marketData) {
  if (allowMockFinancialFallback()) return;
  if (financials?.dataSource === 'mock') {
    throw new Error(
      'Financial statements unavailable — synthetic fallback is disabled (ALLOW_MOCK_DATA=false).'
    );
  }
  if (marketData?.marketDataSource === 'mock') {
    throw new Error(
      'Market data unavailable — synthetic fallback is disabled (ALLOW_MOCK_DATA=false).'
    );
  }
}

/**
 * Fail fast when a resolved ticker has no path to real fundamentals.
 * Prevents names like "Lonza" (SIX-listed, AV→LZAGF OTC) from silently
 * producing scores from mock data in development.
 */
async function assertPublicDataCoverage(company) {
  const ticker = company.ticker;

  if (financialDataService.isNonUsSymbol(ticker)) {
    if (!eodhd.isConfigured()) {
      throw new Error(
        `${company.name} (${ticker}) requires EODHD for non-US exchange symbols. ` +
          'Set EODHD_API_TOKEN or use the Private Company tab to enter financials manually.'
      );
    }
    return;
  }

  const onEdgar = await secEdgar.resolveCompany(ticker);
  if (!onEdgar && !eodhd.isConfigured()) {
    throw new Error(
      `${company.name} (${ticker}) is not an SEC filer and EODHD is not configured. ` +
        'Companies like Lonza list on local exchanges only (e.g. SIX, LSE). ' +
        'Configure EODHD_API_TOKEN or enter financials under Private Company.'
    );
  }
}

/**
 * Analyze individual public (listed) company
 */
async function analyzeCompany(companyInput, useCase = 'vendor') {
  try {
    console.log(`Analyzing ${companyInput}...`);
    
    // Step 1: Resolve company ticker and get overview
    const company = await financialDataService.resolveCompanyTicker(companyInput);
    console.log(`Resolved ${companyInput} to ${company.ticker} - ${company.name}`);

    await assertPublicDataCoverage(company);

    // Step 2: Get financial data in parallel
    const [financials, marketData] = await Promise.all([
      financialDataService.getFinancialStatements(company.ticker),
      financialDataService.getCurrentPrice(company.ticker)
    ]);

    rejectSyntheticData(financials, marketData);

    // Step 3: Calculate ratios and distress scores (Altman + Ohlson)
    const calculatedRatios = ratioCalculatorService.calculateAllRatios(
      financials, 
      marketData, 
      { ...company, ownership: 'public' }
    );

    // Step 4: Generate AI analysis (persona-aware)
    const aiAnalysis = await aiAnalysisService.generateCompanyAnalysis({
      company,
      ratios: calculatedRatios.ratios,
      distressScore: calculatedRatios.distressScore,
      ohlsonScore: calculatedRatios.ohlsonScore,
      distressAgreement: calculatedRatios.distressAgreement,
      trend: calculatedRatios.trend,
      marketData,
      ownership: 'public',
      useCase
    });

    console.log(`Completed analysis for ${company.ticker} (Z-Score: ${calculatedRatios.distressScore.altmanZScore})`);

    const financialPeriodEnd =
      financials?.balanceSheet?.fiscalDateEnding ||
      financials?.incomeStatement?.fiscalDateEnding ||
      financials?.cashFlow?.fiscalDateEnding ||
      null;

    return {
      company: {
        ...company,
        ownership: 'public',
        companyType: calculatedRatios.distressScore.companyType
      },
      ratios: calculatedRatios.ratios,
      marketData,
      analysis: {
        distressScore: calculatedRatios.distressScore,
        ohlsonScore: calculatedRatios.ohlsonScore,
        distressAgreement: calculatedRatios.distressAgreement,
        trend: calculatedRatios.trend,
        aiAnalysis,
        dataQuality: calculatedRatios.dataQuality,
        calculationDate: calculatedRatios.calculationDate,
        dataLineage: {
          financialPeriodEnd,
          marketAsOf: marketData?.asOf || null,
          financialDataSource: financials?.dataSource || null,
          marketDataSource: marketData?.marketDataSource || null,
          altmanFormulaVariant: calculatedRatios.distressScore?.formulaLabel || null,
          ownership: 'public',
          filingForm: financials?.filingForm || null,
          statementCurrency: financials?.currency || null,
          accountingStandard: financials?.accountingStandard || null,
          sourceCaveats: financials?.caveats || []
        }
      }
    };

  } catch (error) {
    console.error(`Error analyzing company ${companyInput}:`, error.message);
    throw error;
  }
}

/**
 * Analyze individual private company from user-supplied statements.
 */
async function analyzePrivateCompany(submission, useCase = 'vendor') {
  const { company, financials, validation } = privateCompanyService.prepareSubmission(submission);

  const calculatedRatios = ratioCalculatorService.calculateAllRatios(financials, null, company);

  const aiAnalysis = await aiAnalysisService.generateCompanyAnalysis({
    company,
    ratios: calculatedRatios.ratios,
    distressScore: calculatedRatios.distressScore,
    ohlsonScore: calculatedRatios.ohlsonScore,
    distressAgreement: calculatedRatios.distressAgreement,
    trend: calculatedRatios.trend,
    marketData: null,
    ownership: 'private',
    useCase
  });

  console.log(`Completed private analysis for ${company.name} (Z-Score: ${calculatedRatios.distressScore.altmanZScore}, mode: ${validation.dataMode})`);

  return {
    company: {
      ...company,
      companyType: calculatedRatios.distressScore.companyType
    },
    ratios: calculatedRatios.ratios,
    marketData: null,
    analysis: {
      distressScore: calculatedRatios.distressScore,
      ohlsonScore: calculatedRatios.ohlsonScore,
      distressAgreement: calculatedRatios.distressAgreement,
      trend: calculatedRatios.trend,
      aiAnalysis,
      dataQuality: calculatedRatios.dataQuality,
      calculationDate: calculatedRatios.calculationDate,
      inputValidation: validation,
      dataLineage: {
        financialPeriodEnd: financials.fiscalPeriodEnd,
        marketAsOf: null,
        financialDataSource: 'user-supplied',
        marketDataSource: null,
        altmanFormulaVariant: calculatedRatios.distressScore?.formulaLabel || null,
        ownership: 'private',
        dataMode: validation.dataMode
      }
    }
  };
}

/**
 * Parse CSV buffer and extract company names/tickers
 */
async function parseCSVFile(buffer) {
  return new Promise((resolve, reject) => {
    const companies = [];
    const seenCompanies = new Set();

    // Create readable stream from buffer for serverless compatibility
    Readable.from(buffer)
      .pipe(csv({
        headers: false, // Don't assume headers
        skipEmptyLines: true
      }))
      .on('data', (row) => {
        // Try to extract company name/ticker from any column
        const values = Object.values(row).map(v => v?.toString().trim()).filter(Boolean);
        
        for (const value of values) {
          if (value && value.length > 0 && value.length < 50) {
            // Clean up the value
            const cleanValue = value
              .replace(/['"]/g, '') // Remove quotes
              .replace(/^\W+|\W+$/g, '') // Remove leading/trailing non-word chars
              .trim();
            
            if (cleanValue && cleanValue.length > 1 && !seenCompanies.has(cleanValue.toUpperCase())) {
              companies.push(cleanValue);
              seenCompanies.add(cleanValue.toUpperCase());
              break; // Only take first valid value from each row
            }
          }
        }
      })
      .on('end', () => {
        console.log(`Parsed ${companies.length} companies from CSV file`);
        resolve(companies);
      })
      .on('error', (error) => {
        console.error('CSV parsing error:', error);
        reject(error);
      });
  });
}

// Error handling middleware
router.use((error, req, res, next) => {
  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({
      error: 'File too large',
      message: 'Please upload a file smaller than 10MB'
    });
  }

  if (error.message === 'Only CSV files are allowed') {
    return res.status(400).json({
      error: 'Invalid file type',
      message: 'Please upload a CSV file'
    });
  }

  console.error('Route error:', error);
  res.status(500).json({
    error: 'Internal server error',
    message: process.env.NODE_ENV === 'development' ? error.message : 'An error occurred'
  });
});

module.exports = router;
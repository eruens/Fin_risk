# Financial Risk Analyzer - Project Scope

## Overview
A comprehensive financial risk analysis platform designed primarily for **corporate** decision-makers—treasury, procurement, corporate development, FP&A, and risk—to assess counterparty and entity financial health and support internal steering. The application leverages OpenAI API for narrative analysis and provides actionable insights through intuitive visualizations. Outputs are framed as **risk assessment and briefing**, not regulated investment advice.

## Target Users
- **Primary buyer (corporate)**: Chief Financial Officer / Treasury, Chief Procurement Officer / supply chain risk, Corporate Development, internal risk and compliance, divisional leadership monitoring subsidiaries or strategic suppliers
- **Primary use**: **Vendor and supplier risk** (supply continuity, concentration, early warning)
- **Adjacent use (same product, holistic)**: **Subsidiary monitoring**; **M&A and private target** triage (public data where available; uploaded financials where not)
- **Secondary**: Financial analysts supporting the above; banks, credit agencies, and investment firms where overlap exists with counterparty assessment

## Core Objectives
- Provide rapid, AI-powered financial risk assessment suitable for **committee-style review**
- Enable batch processing for **portfolios** of suppliers, entities, or pipeline targets
- Deliver executive-ready reports with **clear risk tiers, mitigations, and diligence prompts**—not equity trade labels as the default
- Support **historical trend** analysis for deterioration vs improvement (especially for suppliers and subsidiaries)
- Where data is incomplete (typical for private vendors or targets), surface **confidence, lineage, and limited-data modes** explicitly

## Corporate Personas & Use Cases

The product maintains **one analysis core** (ratios, distress scores, AI narrative) and applies **persona-specific defaults** for language, portfolio roll-ups, and mitigation playbooks. The UX or API SHOULD accept a **`useCase`** (or equivalent) of `vendor` | `subsidiary` | `ma_private` with optional metadata (e.g., spend concentration tier, geography, entity relationship).

### Persona A: Vendor & supplier risk (primary)
- **Job to be done**: Protect **operational continuity**; prioritize review of counterparties that could disrupt supply or service levels.
- **Emphasis**: Liquidity, leverage, cash conversion, and **trend** (multi-period deterioration). Listed equity price momentum is secondary to **solvency and runway** for many suppliers.
- **Portfolio features**: Risk **tier distribution**, identification of **deteriorating** names, optional **concentration context** (e.g., % of spend or criticality flag supplied by the user—may be manual at first).
- **Mitigations (illustrative categories)**: Dual or backup sourcing, inventory or safety stock, contract and payment terms, escalation paths (procurement + treasury + legal), internal policies for prepayment or support.
- **Data reality**: Many suppliers are **private** or thinly listed; the roadmap MUST include **uploaded financials** (Excel/CSV or extracted documents) or explicit **shallow-data / qualitative** briefing when public filings are unavailable.

### Persona B: Subsidiary monitoring
- **Job to be done**: **Consistent internal grading** of entities; board- or management-ready summaries; catch deterioration early.
- **Emphasis**: **Comparability**—aligned fiscal periods, FX notes for international entities, clarity when analyzing a **listed parent** vs a **non-filing subsidiary** (system should flag mismatch).
- **Portfolio features**: Roll-up of tiers, **period-over-period movers**, worst entities—not misleading blended averages across incompatible distress models without cohort separation.
- **Mitigations**: Intercompany support, dividend or cash sweeps, refi or guarantee structure, board remediation plans, internal KPI or covenant-style monitoring.
- **Governance**: Strong expectation of **audit trail** (who ran analysis, as-of date, model/data version) and exportable evidence for internal controls.

### Persona C: M&A & private targets
- **Job to be done**: **Fast triage** and **diligence question generation**—not a fairness opinion or price recommendation.
- **Emphasis**: Same ratio and distress core, but AI narrative SHOULD stress **normalization** (EBITDA, NWC, debt-like items, related-party) and **diligence requests** for management and QoE providers.
- **Outputs**: Red flags, **question lists**, and structural deal risks; avoid default **Buy/Hold/Sell** framing for this persona.
- **Holistic link**: Deepening vendor or subsidiary understanding uses the same metrics; only the **tone and follow-ups** change toward deal and integration risk.

### Cross-persona requirements
- **Disclosures**: Prominent notice that outputs are **decision-support only**, based on third-party data and stated assumptions—not legal, accounting, or investment advice.
- **Lineage**: Each summary SHOULD tie to **fiscal period end**, **data source**, and **formula variant** (e.g., Altman manufacturing vs non-manufacturing) where applicable.
- **Mitigations & diligence**: Structured sections in reports—**liquidity / leverage / earnings / operational / next steps**—with persona-tuned examples, not generic bullet lists alone.

## Technical Architecture

### Frontend
- **Framework**: React.js
- **Styling**: Modern CSS framework (TailwindCSS recommended)
- **Charts**: Chart.js or D3.js for interactive visualizations
- **File Upload**: Support for Excel, CSV, PDF, and Word document parsing

### Backend
- **Runtime**: Node.js
- **Framework**: Express.js
- **AI Integration**: OpenAI API for financial analysis and recommendations
- **Data Processing**: Libraries for Excel/CSV parsing, PDF text extraction
- **PDF Generation**: High-quality report generation

### Deployment
- **Platform**: Vercel (frontend + serverless functions)
- **Database**: Consider cloud database for caching results and user data

## Functional Requirements

### 1. Data Input Methods

#### Manual Input
- Company name search with autocomplete
- Stock ticker symbol input
- Validation against financial databases
- Support for multiple companies in a single session

#### Batch Upload
- **Excel files**: Parse company lists from spreadsheets
- **CSV files**: Process comma-separated company data
- **PDF documents**: Extract company names/tickers using OCR/text parsing
- **Word documents**: Parse .docx files for company information
- File validation and error handling
- Progress indicators for large batch processing

### 2. Financial Analysis Components

#### A. Financial Ratios Analysis
**Liquidity Ratios**
- Current Ratio
- Quick Ratio (Acid-Test)
- Cash Ratio
- Operating Cash Flow Ratio

**Leverage/Solvency Ratios**
- Debt-to-Equity Ratio
- Debt-to-Assets Ratio
- Interest Coverage Ratio
- Times Interest Earned Ratio
- Debt Service Coverage Ratio

**Profitability Ratios**
- Return on Assets (ROA)
- Return on Equity (ROE)
- Return on Investment (ROI)
- Gross Profit Margin
- Net Profit Margin
- Operating Margin

**Cash Flow Ratios**
- Operating Cash Flow to Sales
- Free Cash Flow Yield
- Cash Flow Coverage Ratio
- Capital Expenditure Coverage Ratio

**Efficiency Ratios**
- Asset Turnover Ratio
- Inventory Turnover
- Receivables Turnover
- Working Capital Turnover

#### B. Financial Distress Scores
**Altman Z-Score**
- Manufacturing companies formula
- Non-manufacturing companies formula
- Service companies formula
- Automatic company-type detection and appropriate formula selection

**Ohlson O-Score**
- Bankruptcy prediction model
- Company-type specific adjustments
- Probability interpretation

#### C. Market-Based Metrics
**Credit Rating Analysis**
- Credit rating interpretation
- Rating agency consolidation
- Investment grade vs. speculative grade classification

**Bond Yield Spread**
- Spread over risk-free rate
- Sector-specific benchmarking
- Credit risk premium analysis

**Merton Model Score**
- Distance-to-default calculation
- Probability of default estimation
- Market-based credit risk assessment

### 3. AI-Powered Analysis & Recommendations

#### High-Level Summaries
- **Ratios Summary**: Overall liquidity, leverage, profitability assessment
- **Distress Summary**: Bankruptcy risk evaluation with confidence levels
- **Market Summary**: Credit worthiness and market perception analysis

#### Risk assessment & steering (corporate default)
- **Overall Risk Rating**: Low/Medium/High (or zone-tier) classification aligned to liquidity, leverage, and distress signals
- **Steering posture**: For corporate personas, prefer **monitor / escalate / engage counterparty / diligence deep-dive** over securities-style Buy/Hold/Sell/Avoid; optional allocator-style language only when explicitly enabled
- **Key Risk Factors**: Prioritized concerns with linkage to underlying metrics where possible
- **Strengths & Resilience**: Positive factors and structural buffers
- **Mitigations & next steps**: Action-oriented levers (persona-specific), owners or functions when appropriate
- **Peer or cohort context**: Industry or size benchmarking where data supports it

#### Optional allocator-style outputs (non-default)
- **Investment-style labels**: Buy/Hold/Sell/Avoid only when product mode is explicitly set for allocator/investor workflows—not the default for corporate buyer

### 4. Historical Analysis

#### Time Series Support
- Historical data retrieval (up to 5 years)
- Year-over-year comparison
- Custom date range selection
- Quarterly and annual data views

#### Trend Analysis
- Ratio trend identification
- Deteriorating vs. improving metrics
- Seasonal pattern recognition
- Predictive trend projections

### 5. Visualization & Reporting

#### Interactive Charts
- **Ratio Trends**: Line charts showing historical performance
- **Radar Charts**: Multi-dimensional ratio comparison
- **Heat Maps**: Portfolio risk overview
- **Waterfall Charts**: Score component breakdown
- **Benchmark Comparisons**: Industry peer analysis

#### Dashboard Features
- Executive summary dashboard
- Drill-down capability for detailed analysis
- Customizable views based on user preferences
- Real-time data refresh options

#### PDF Report Generation
- **Executive Summary**: 1-2 page high-level overview
- **Detailed Analysis**: Comprehensive multi-page report
- **Custom Branding**: Company logo and styling options
- **High-Quality Charts**: Vector graphics for crisp printing
- **Exportable Data**: Include raw data tables

### 6. User Experience Features

#### Interface Design
- Clean, professional design suitable for executives
- Intuitive navigation with minimal learning curve
- Responsive design for desktop and tablet use
- Dark/light mode toggle

#### Performance & Reliability
- Fast loading times (<3 seconds for analysis)
- Progress indicators for long-running operations
- Error handling with clear user feedback
- Graceful fallbacks for API failures

#### Data Management
- Session persistence
- Analysis history tracking
- Comparison tools for multiple companies
- Export options (Excel, CSV, JSON)

## Non-Functional Requirements

### Performance
- Support for concurrent analysis of up to 50 companies
- API response times under 10 seconds per company
- Batch processing of 100+ companies within 5 minutes
- 99.5% uptime target

### Security
- Secure file upload with virus scanning
- Data encryption in transit and at rest
- No persistent storage of sensitive financial data
- Rate limiting to prevent API abuse

### Scalability
- Serverless architecture for automatic scaling
- CDN integration for global performance
- Database optimization for large datasets
- Queue system for batch processing

### Compliance
- GDPR compliance for data handling
- SOC 2 Type II considerations
- Financial data handling best practices
- Audit trail for analysis requests

## Success Metrics

### User Engagement
- Average session duration > 15 minutes
- Report download rate > 60%
- User return rate > 40% within 30 days

### Performance Metrics
- Analysis accuracy validation against known financial distress cases
- User satisfaction score > 4.0/5.0
- Support ticket volume < 5% of total analyses

### Business Metrics
- Time-to-insight reduction: From hours to minutes
- Decision confidence improvement (user survey)
- Portfolio risk assessment efficiency gains

## Future Enhancements (Phase 2+)
- **`useCase`-aware UX**: Onboarding, copy, portfolio widgets, and PDF sections tuned by vendor / subsidiary / M&A persona
- **Private & uploaded financials**: Parser and validation pipeline for supplier and target workflows where tickers are insufficient
- Real-time alerts for portfolio companies (suppliers, subsidiaries, or pipeline)
- ESG (Environmental, Social, Governance) scoring
- Machine learning model training on user feedback
- API access for institutional clients
- Mobile application development
- Integration with popular financial data providers

## Risk Mitigation
- **Data Accuracy**: Implement multiple data source validation
- **API Reliability**: Build redundancy and caching mechanisms
- **User Adoption**: Conduct user testing throughout development
- **Regulatory Changes**: Monitor financial regulation updates
- **Technology Dependencies**: Plan for OpenAI API alternatives

## Delivery Timeline Considerations
- **MVP**: Core analysis features with manual input (4-6 weeks)
- **Beta**: Add batch upload and PDF reports (2-3 weeks)
- **V1.0**: Polish UI, add historical analysis (2-3 weeks)
- **V1.1**: Performance optimization and additional features (ongoing)

## Success Criteria
The application will be considered successful when:
1. Users can complete a comprehensive risk analysis in under 5 minutes
2. Generated reports provide actionable insights that influence **corporate** decisions (supplier tiers, subsidiary oversight, diligence prioritization) with clear assumptions and limitations stated
3. The platform processes batch analyses efficiently without performance degradation
4. User feedback indicates the tool significantly improves decision-making speed and confidence for **treasury, procurement, and corporate development** stakeholders

## Related documents
- **`FAANG_EXECUTION_CHECKLIST.md`** — Prioritized, checkable backlog bridging institutional defendability (CFO / committee bar) with product polish (clarity, reliability, completeness).
- **`.github/LABELS.md`** — GitHub labels, milestones, and issue template for tracking checklist work.
import React, { useState, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import { Search, Upload, FileText, AlertCircle, Zap, Shield, CheckSquare, Square, Building2, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { uploadCSV } from '../services/api';

const USE_CASE_OPTIONS = [
  { value: 'vendor', label: 'Vendor / supplier risk', description: 'Counterparty continuity screening for procurement & treasury' },
  { value: 'subsidiary', label: 'Subsidiary monitoring', description: 'Internal entity grading for group finance & boards' },
  { value: 'ma_private', label: 'M&A / target triage', description: 'Deal screening with diligence questions, no trade calls' },
  { value: 'investor', label: 'Investor mode', description: 'Classic Buy/Hold/Sell/Avoid framing' }
];

const REQUIRED_FINANCIAL_FIELDS = [
  { key: 'totalRevenue', label: 'Total revenue (annual)' },
  { key: 'totalAssets', label: 'Total assets' },
  { key: 'totalLiabilities', label: 'Total liabilities' },
  { key: 'totalCurrentAssets', label: 'Total current assets' },
  { key: 'totalCurrentLiabilities', label: 'Total current liabilities' },
  { key: 'totalShareholderEquity', label: 'Total shareholder equity' }
];

const OPTIONAL_FINANCIAL_FIELDS = [
  { key: 'netIncome', label: 'Net income' },
  { key: 'ebit', label: 'EBIT' },
  { key: 'grossProfit', label: 'Gross profit' },
  { key: 'operatingIncome', label: 'Operating income' },
  { key: 'interestExpense', label: 'Interest expense' },
  { key: 'retainedEarnings', label: 'Retained earnings' },
  { key: 'cash', label: 'Cash & equivalents' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'accountsReceivable', label: 'Accounts receivable' },
  { key: 'longTermDebt', label: 'Long-term debt' },
  { key: 'shortTermDebt', label: 'Short-term debt' },
  { key: 'operatingCashflow', label: 'Operating cash flow' },
  { key: 'capitalExpenditures', label: 'Capital expenditures' }
];

const emptyPrivateForm = () => ({
  name: '',
  industry: '',
  companyType: 'non-manufacturing',
  fiscalPeriodEnd: '',
  currency: 'USD',
  financials: {},
  priorYear: { fiscalPeriodEnd: '', financials: {} }
});

const InputSection = ({ onAnalyze, onAnalyzePrivate, error }) => {
  const [companies, setCompanies] = useState('');
  const [csvCompanies, setCsvCompanies] = useState([]);
  const [selectedCompanies, setSelectedCompanies] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [activeTab, setActiveTab] = useState('manual');
  const [useCase, setUseCase] = useState('vendor');
  const [privateForm, setPrivateForm] = useState(emptyPrivateForm());
  const [privateQueue, setPrivateQueue] = useState([]);
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [showPriorYear, setShowPriorYear] = useState(false);

  const onDrop = useCallback(async (acceptedFiles) => {
    const file = acceptedFiles[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.csv')) {
      toast.error('Please upload a CSV file');
      return;
    }

    try {
      setIsUploading(true);
      const result = await uploadCSV(file);
      
      if (result.success) {
        setCsvCompanies(result.companies);
        setSelectedCompanies(result.companies.map((_, index) => index)); // Select all by default
        toast.success(`Successfully loaded ${result.companies.length} companies`);
      } else {
        toast.error(result.message || 'Failed to process CSV file');
      }
    } catch (err) {
      toast.error(err.message || 'Failed to upload CSV file');
      console.error('CSV upload error:', err);
    } finally {
      setIsUploading(false);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.ms-excel': ['.csv']
    },
    maxFiles: 1,
    maxSize: 10 * 1024 * 1024 // 10MB
  });

  const handleManualAnalyze = () => {
    const companyList = companies
      .split(/[,\n]/)
      .map(company => company.trim())
      .filter(Boolean);

    if (companyList.length === 0) {
      toast.error('Please enter at least one company name or ticker');
      return;
    }

    if (companyList.length > 50) {
      toast.error('Maximum 50 companies allowed per analysis');
      return;
    }

    onAnalyze(companyList, useCase);
  };

  const handleCsvAnalyze = () => {
    if (csvCompanies.length === 0) {
      toast.error('Please upload a CSV file first');
      return;
    }

    if (selectedCompanies.length === 0) {
      toast.error('Please select at least one company to analyze');
      return;
    }

    const selectedCompanyNames = selectedCompanies.map(index => csvCompanies[index]);
    onAnalyze(selectedCompanyNames, useCase);
  };

  const handlePrivateFieldChange = (key, value) => {
    setPrivateForm(prev => ({
      ...prev,
      financials: { ...prev.financials, [key]: value }
    }));
  };

  const handlePriorYearFieldChange = (key, value) => {
    setPrivateForm(prev => ({
      ...prev,
      priorYear: { ...prev.priorYear, financials: { ...prev.priorYear.financials, [key]: value } }
    }));
  };

  /** Convert form state into the API submission shape (attaches priorYears when filled in). */
  const toSubmission = (form) => {
    const submission = {
      name: form.name,
      industry: form.industry,
      companyType: form.companyType,
      fiscalPeriodEnd: form.fiscalPeriodEnd,
      currency: form.currency,
      financials: form.financials
    };
    const priorFilled = Object.values(form.priorYear?.financials || {}).some(v => String(v).trim() !== '');
    if (priorFilled && form.priorYear.fiscalPeriodEnd) {
      submission.priorYears = [{
        fiscalPeriodEnd: form.priorYear.fiscalPeriodEnd,
        financials: form.priorYear.financials
      }];
    }
    return submission;
  };

  const validatePrivateForm = () => {
    if (!privateForm.name.trim()) {
      toast.error('Company name is required');
      return false;
    }
    for (const field of REQUIRED_FINANCIAL_FIELDS) {
      const value = privateForm.financials[field.key];
      if (value === undefined || value === null || String(value).trim() === '') {
        toast.error(`${field.label} is required`);
        return false;
      }
      if (Number.isNaN(Number(String(value).replace(/[,\s$]/g, '')))) {
        toast.error(`${field.label} must be a number`);
        return false;
      }
    }
    return true;
  };

  const handleAddPrivateCompany = () => {
    if (!validatePrivateForm()) return;
    setPrivateQueue(prev => [...prev, privateForm]);
    setPrivateForm(emptyPrivateForm());
    toast.success(`${privateForm.name} added — add another or run the analysis`);
  };

  const handlePrivateAnalyze = () => {
    let queue = privateQueue;
    // If the form currently holds a valid unadded company, include it.
    if (privateForm.name.trim()) {
      if (!validatePrivateForm()) return;
      queue = [...privateQueue, privateForm];
    }
    if (queue.length === 0) {
      toast.error('Add at least one private company');
      return;
    }
    onAnalyzePrivate(queue.map(toSubmission), useCase);
    setPrivateQueue([]);
    setPrivateForm(emptyPrivateForm());
  };

  const handleRemoveQueued = (index) => {
    setPrivateQueue(prev => prev.filter((_, i) => i !== index));
  };

  const handleClearCsv = () => {
    setCsvCompanies([]);
    setSelectedCompanies([]);
  };

  const handleCompanySelect = (index) => {
    setSelectedCompanies(prev => {
      if (prev.includes(index)) {
        return prev.filter(i => i !== index);
      } else {
        return [...prev, index];
      }
    });
  };

  const handleSelectAll = () => {
    if (selectedCompanies.length === csvCompanies.length) {
      setSelectedCompanies([]);
    } else {
      setSelectedCompanies(csvCompanies.map((_, index) => index));
    }
  };

  return (
    <section className="input-section modern-input">
      <div className="container">
        <div className="input-hero modern-hero">
          <div className="hero-badge">
            <Shield size={16} />
            Professional Financial Analysis
          </div>
          <h2 className="input-title modern-title">
            Transform Company Names into 
            <span className="title-highlight"> Professional Risk Analysis</span>
          </h2>
          <p className="input-subtitle modern-subtitle">
            Get comprehensive financial risk assessment with Altman Z-Score, AI insights, and executive-ready reports in under 30 seconds
          </p>
          <div className="hero-features">
            <div className="feature-badge">
              <Zap size={14} />
              <span>30-Second Analysis</span>
            </div>
            <div className="feature-badge">
              <Shield size={14} />
              <span>Bankruptcy Risk Assessment</span>
            </div>
          </div>
        </div>

        <div className="input-card modern-card">
          {/* Use-case selector — tunes analysis language, mitigations, and report framing */}
          <div className="usecase-selector">
            <span className="usecase-label">Analysis lens</span>
            <div className="usecase-options">
              {USE_CASE_OPTIONS.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={`usecase-option ${useCase === option.value ? 'usecase-active' : ''}`}
                  onClick={() => setUseCase(option.value)}
                  title={option.description}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="usecase-description">
              {USE_CASE_OPTIONS.find(o => o.value === useCase)?.description}
            </p>
          </div>

          <div className="input-tabs">
            <button
              className={`tab ${activeTab === 'manual' ? 'tab-active' : ''}`}
              onClick={() => setActiveTab('manual')}
            >
              <Search size={18} />
              Public Companies
            </button>
            <button
              className={`tab ${activeTab === 'csv' ? 'tab-active' : ''}`}
              onClick={() => setActiveTab('csv')}
            >
              <Upload size={18} />
              Batch Upload
            </button>
            <button
              className={`tab ${activeTab === 'private' ? 'tab-active' : ''}`}
              onClick={() => setActiveTab('private')}
            >
              <Building2 size={18} />
              Private Company
            </button>
          </div>

          {activeTab === 'manual' && (
            <div className="tab-content">
              <div className="manual-input">
                <label htmlFor="companies" className="input-label">
                  Company Names or Tickers
                </label>
                <textarea
                  id="companies"
                  className="textarea input"
                  placeholder="Enter company names or tickers (comma-separated)&#10;&#10;Examples:&#10;AAPL, Microsoft, Tesla&#10;Apple Inc, MSFT, TSLA&#10;One per line also works"
                  value={companies}
                  onChange={(e) => setCompanies(e.target.value)}
                  rows={6}
                />
                <div className="input-help">
                  <p className="text-sm text-neutral-600">
                    Enter up to 50 companies. Supports company names (Apple, Microsoft) or tickers (AAPL, MSFT).
                  </p>
                </div>
              </div>

              <button
                className="btn btn-primary btn-lg analyze-btn"
                onClick={handleManualAnalyze}
                disabled={!companies.trim()}
              >
                <Zap size={20} />
                Analyze Now
              </button>
            </div>
          )}

          {activeTab === 'csv' && (
            <div className="tab-content">
              <div
                {...getRootProps()}
                className={`dropzone ${isDragActive ? 'dropzone-active' : ''} ${csvCompanies.length > 0 ? 'dropzone-success' : ''}`}
              >
                <input {...getInputProps()} />
                <div className="dropzone-content">
                  {isUploading ? (
                    <div className="dropzone-uploading">
                      <div className="loading-spinner"></div>
                      <p>Processing CSV file...</p>
                    </div>
                  ) : csvCompanies.length > 0 ? (
                    <div className="dropzone-success-content">
                      <FileText size={48} className="text-safe" />
                      <p className="text-lg font-semibold">
                        {csvCompanies.length} companies loaded
                      </p>
                      <p className="text-sm text-neutral-600">
                        Ready for analysis
                      </p>
                      <button
                        className="btn btn-secondary btn-sm mt-4"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleClearCsv();
                        }}
                      >
                        Upload Different File
                      </button>
                    </div>
                  ) : (
                    <div className="dropzone-empty">
                      <Upload size={48} className="text-neutral-400" />
                      <p className="text-lg font-semibold">
                        {isDragActive ? 'Drop CSV file here' : 'Upload CSV file'}
                      </p>
                      <p className="text-sm text-neutral-600">
                        Drag & drop or click to browse
                      </p>
                      <p className="text-xs text-neutral-500 mt-2">
                        Maximum file size: 10MB
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {csvCompanies.length > 0 && (
                <div className="csv-selection">
                  <div className="selection-header">
                    <h4 className="selection-title">
                      Select Companies to Analyze ({selectedCompanies.length} of {csvCompanies.length} selected)
                    </h4>
                    <button
                      className="select-all-btn"
                      onClick={handleSelectAll}
                      type="button"
                    >
                      {selectedCompanies.length === csvCompanies.length ? (
                        <>
                          <CheckSquare size={16} />
                          Deselect All
                        </>
                      ) : (
                        <>
                          <CheckSquare size={16} />
                          Select All
                        </>
                      )}
                    </button>
                  </div>
                  
                  <div className="company-selection-grid">
                    {csvCompanies.map((company, index) => (
                      <div
                        key={index}
                        className={`company-selection-item ${selectedCompanies.includes(index) ? 'selected' : ''}`}
                        onClick={() => handleCompanySelect(index)}
                      >
                        <div className="selection-checkbox">
                          {selectedCompanies.includes(index) ? (
                            <CheckSquare size={18} className="text-primary" />
                          ) : (
                            <Square size={18} className="text-neutral-400" />
                          )}
                        </div>
                        <span className="company-name">{company}</span>
                      </div>
                    ))}
                  </div>

                  {csvCompanies.length > 10 && (
                    <div className="selection-summary">
                      <p className="text-sm text-neutral-600">
                        {selectedCompanies.length} companies selected for analysis
                      </p>
                    </div>
                  )}
                </div>
              )}

              <button
                className="btn btn-primary btn-lg analyze-btn"
                onClick={handleCsvAnalyze}
                disabled={csvCompanies.length === 0 || selectedCompanies.length === 0}
              >
                <Zap size={20} />
                Analyze {selectedCompanies.length} Selected {selectedCompanies.length === 1 ? 'Company' : 'Companies'}
              </button>
            </div>
          )}

          {activeTab === 'private' && (
            <div className="tab-content">
              <div className="private-intro">
                <p className="text-sm text-neutral-600">
                  For suppliers, subsidiaries, or targets without a listed ticker. Enter the latest annual figures
                  in whole currency units. The book-equity Altman variants (Z' for manufacturers, Z'' otherwise)
                  and the Ohlson O-Score are applied — no market data required.
                </p>
              </div>

              {privateQueue.length > 0 && (
                <div className="private-queue">
                  <h4 className="selection-title">Queued for analysis ({privateQueue.length})</h4>
                  {privateQueue.map((entry, index) => (
                    <div key={index} className="queue-item">
                      <span>{entry.name} — {entry.companyType === 'manufacturing' ? 'Manufacturing' : 'Non-manufacturing'}</span>
                      <button type="button" className="queue-remove" onClick={() => handleRemoveQueued(index)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="private-form">
                <div className="form-grid">
                  <div className="form-field form-field-wide">
                    <label className="input-label">Company name *</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="Acme Industrial GmbH"
                      value={privateForm.name}
                      onChange={(e) => setPrivateForm(prev => ({ ...prev, name: e.target.value }))}
                    />
                  </div>

                  <div className="form-field">
                    <label className="input-label">Industry</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="Industrial components"
                      value={privateForm.industry}
                      onChange={(e) => setPrivateForm(prev => ({ ...prev, industry: e.target.value }))}
                    />
                  </div>

                  <div className="form-field">
                    <label className="input-label">Company type</label>
                    <select
                      className="input"
                      value={privateForm.companyType}
                      onChange={(e) => setPrivateForm(prev => ({ ...prev, companyType: e.target.value }))}
                    >
                      <option value="non-manufacturing">Non-manufacturing / services</option>
                      <option value="manufacturing">Manufacturing</option>
                    </select>
                  </div>

                  <div className="form-field">
                    <label className="input-label">Fiscal period end</label>
                    <input
                      type="date"
                      className="input"
                      value={privateForm.fiscalPeriodEnd}
                      onChange={(e) => setPrivateForm(prev => ({ ...prev, fiscalPeriodEnd: e.target.value }))}
                    />
                  </div>

                  <div className="form-field">
                    <label className="input-label">Currency</label>
                    <input
                      type="text"
                      className="input"
                      placeholder="USD"
                      maxLength={3}
                      value={privateForm.currency}
                      onChange={(e) => setPrivateForm(prev => ({ ...prev, currency: e.target.value.toUpperCase() }))}
                    />
                  </div>
                </div>

                <h4 className="form-section-title">Required financials *</h4>
                <div className="form-grid">
                  {REQUIRED_FINANCIAL_FIELDS.map(field => (
                    <div key={field.key} className="form-field">
                      <label className="input-label">{field.label}</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="input"
                        placeholder="0"
                        value={privateForm.financials[field.key] ?? ''}
                        onChange={(e) => handlePrivateFieldChange(field.key, e.target.value)}
                      />
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="optional-toggle"
                  onClick={() => setShowOptionalFields(!showOptionalFields)}
                >
                  {showOptionalFields ? 'Hide' : 'Show'} optional fields (improves confidence — retained earnings, EBIT, and operating cash flow matter most)
                </button>

                {showOptionalFields && (
                  <div className="form-grid">
                    {OPTIONAL_FINANCIAL_FIELDS.map(field => (
                      <div key={field.key} className="form-field">
                        <label className="input-label">{field.label}</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          className="input"
                          placeholder="Optional"
                          value={privateForm.financials[field.key] ?? ''}
                          onChange={(e) => handlePrivateFieldChange(field.key, e.target.value)}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="optional-toggle"
                  onClick={() => setShowPriorYear(!showPriorYear)}
                >
                  {showPriorYear ? 'Hide' : 'Add'} prior fiscal year (optional — enables trend analysis and strengthens the Ohlson model)
                </button>

                {showPriorYear && (
                  <>
                    <div className="form-grid">
                      <div className="form-field">
                        <label className="input-label">Prior fiscal period end *</label>
                        <input
                          type="date"
                          className="input"
                          value={privateForm.priorYear.fiscalPeriodEnd}
                          onChange={(e) => setPrivateForm(prev => ({
                            ...prev,
                            priorYear: { ...prev.priorYear, fiscalPeriodEnd: e.target.value }
                          }))}
                        />
                      </div>
                    </div>
                    <div className="form-grid">
                      {[...REQUIRED_FINANCIAL_FIELDS, { key: 'netIncome', label: 'Net income' }, { key: 'ebit', label: 'EBIT' }].map(field => (
                        <div key={`prior-${field.key}`} className="form-field">
                          <label className="input-label">{field.label} (prior year)</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            className="input"
                            placeholder="0"
                            value={privateForm.priorYear.financials[field.key] ?? ''}
                            onChange={(e) => handlePriorYearFieldChange(field.key, e.target.value)}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <div className="private-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleAddPrivateCompany}
                  >
                    <Plus size={18} />
                    Add Another Company
                  </button>

                  <button
                    className="btn btn-primary btn-lg analyze-btn"
                    onClick={handlePrivateAnalyze}
                    disabled={privateQueue.length === 0 && !privateForm.name.trim()}
                  >
                    <Zap size={20} />
                    Analyze {privateQueue.length + (privateForm.name.trim() ? 1 : 0)} {privateQueue.length + (privateForm.name.trim() ? 1 : 0) === 1 ? 'Company' : 'Companies'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="error-message">
              <AlertCircle size={20} />
              <p>{error}</p>
            </div>
          )}
        </div>

        <div className="input-features">
          <div className="feature-grid">
            <div className="feature-card">
              <div className="feature-icon bg-safe">
                <Shield size={24} />
              </div>
              <h3>Bankruptcy Risk Scoring</h3>
              <p>Altman Z-Score calculation with automatic company-type detection</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon bg-grey">
                <Search size={24} />
              </div>
              <h3>AI-Powered Analysis</h3>
              <p>Professional insights and recommendations from advanced AI</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon bg-distress">
                <FileText size={24} />
              </div>
              <h3>Executive Reports</h3>
              <p>High-quality PDF reports ready for boardroom presentations</p>
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
        .input-section {
          padding: var(--space-16) 0;
        }
        
        .input-hero {
          text-align: center;
          margin-bottom: var(--space-12);
        }
        
        .input-title {
          font-size: var(--font-size-3xl);
          font-weight: var(--font-weight-bold);
          color: var(--color-neutral-900);
          margin-bottom: var(--space-4);
          line-height: 1.2;
        }
        
        .input-subtitle {
          font-size: var(--font-size-lg);
          color: var(--color-neutral-600);
          max-width: 600px;
          margin: 0 auto;
          line-height: 1.6;
        }
        
        .input-card {
          background: white;
          border-radius: var(--radius-xl);
          box-shadow: var(--shadow-lg);
          overflow: hidden;
          margin-bottom: var(--space-16);
        }
        
        .usecase-selector {
          padding: var(--space-4) var(--space-6);
          border-bottom: 1px solid var(--color-neutral-200);
          background: var(--color-neutral-50);
        }

        .usecase-label {
          display: block;
          font-size: var(--font-size-xs);
          font-weight: var(--font-weight-semibold);
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--color-neutral-600);
          margin-bottom: var(--space-2);
        }

        .usecase-options {
          display: flex;
          flex-wrap: wrap;
          gap: var(--space-2);
        }

        .usecase-option {
          padding: var(--space-2) var(--space-3);
          border: 1px solid var(--color-neutral-300);
          border-radius: var(--radius-md);
          background: white;
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-medium);
          color: var(--color-neutral-700);
          cursor: pointer;
          transition: all 0.15s ease-out;
        }

        .usecase-option:hover {
          border-color: var(--color-primary);
        }

        .usecase-active {
          background: var(--color-primary);
          border-color: var(--color-primary);
          color: white;
        }

        .usecase-description {
          margin: var(--space-2) 0 0;
          font-size: var(--font-size-xs);
          color: var(--color-neutral-500);
        }

        .private-intro {
          margin-bottom: var(--space-4);
          padding: var(--space-3) var(--space-4);
          background: var(--color-neutral-50);
          border-radius: var(--radius-lg);
          border-left: 4px solid var(--color-primary);
        }

        .private-queue {
          margin-bottom: var(--space-4);
        }

        .queue-item {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: var(--space-2) var(--space-3);
          margin-top: var(--space-2);
          background: var(--color-neutral-50);
          border: 1px solid var(--color-neutral-200);
          border-radius: var(--radius-md);
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-medium);
        }

        .queue-remove {
          background: none;
          border: none;
          color: var(--color-distress);
          cursor: pointer;
          padding: var(--space-1);
        }

        .form-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
          gap: var(--space-3);
          margin-bottom: var(--space-4);
        }

        .form-field-wide {
          grid-column: span 2;
        }

        .form-field .input-label {
          margin-bottom: var(--space-1);
          font-size: var(--font-size-xs);
        }

        .form-section-title {
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-800);
          margin: var(--space-4) 0 var(--space-3);
        }

        .optional-toggle {
          display: block;
          width: 100%;
          text-align: left;
          background: none;
          border: none;
          color: var(--color-primary);
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-medium);
          cursor: pointer;
          padding: var(--space-2) 0;
          margin-bottom: var(--space-3);
        }

        .private-actions {
          display: flex;
          gap: var(--space-3);
          align-items: center;
          flex-wrap: wrap;
        }

        .input-tabs {
          display: flex;
          border-bottom: 1px solid var(--color-neutral-200);
        }
        
        .tab {
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: var(--space-2);
          padding: var(--space-4) var(--space-6);
          background: none;
          border: none;
          font-size: var(--font-size-base);
          font-weight: var(--font-weight-medium);
          color: var(--color-neutral-600);
          cursor: pointer;
          transition: all 0.2s ease-out;
          border-bottom: 3px solid transparent;
        }
        
        .tab:hover {
          background: var(--color-neutral-50);
          color: var(--color-neutral-800);
        }
        
        .tab-active {
          color: var(--color-primary);
          border-bottom-color: var(--color-primary);
          background: var(--color-neutral-50);
        }
        
        .tab-content {
          padding: var(--space-8);
        }
        
        .input-label {
          display: block;
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-700);
          margin-bottom: var(--space-2);
        }
        
        .input-help {
          margin-top: var(--space-2);
        }
        
        .analyze-btn {
          width: 100%;
          margin-top: var(--space-6);
        }
        
        .dropzone {
          border: 2px dashed var(--color-neutral-300);
          border-radius: var(--radius-lg);
          padding: var(--space-8);
          text-align: center;
          cursor: pointer;
          transition: all 0.2s ease-out;
          background: var(--color-neutral-50);
        }
        
        .dropzone:hover {
          border-color: var(--color-neutral-400);
          background: var(--color-neutral-100);
        }
        
        .dropzone-active {
          border-color: var(--color-primary);
          background: rgba(0, 122, 255, 0.05);
        }
        
        .dropzone-success {
          border-color: var(--color-safe);
          background: rgba(0, 212, 170, 0.05);
        }
        
        .dropzone-content {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--space-3);
        }
        
        .dropzone-uploading {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--space-3);
        }
        
        .dropzone-empty,
        .dropzone-success-content {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--space-2);
        }
        
        .csv-preview {
          margin: var(--space-6) 0;
          padding: var(--space-4);
          background: var(--color-neutral-50);
          border-radius: var(--radius-lg);
        }
        
        .company-tags {
          display: flex;
          flex-wrap: wrap;
          gap: var(--space-2);
          margin-top: var(--space-2);
        }
        
        .company-tag {
          display: inline-flex;
          align-items: center;
          padding: var(--space-1) var(--space-3);
          background: white;
          border: 1px solid var(--color-neutral-300);
          border-radius: var(--radius-md);
          font-size: var(--font-size-xs);
          font-weight: var(--font-weight-medium);
          color: var(--color-neutral-700);
        }
        
        .company-tag-more {
          background: var(--color-neutral-200);
          border-color: var(--color-neutral-300);
          color: var(--color-neutral-600);
        }
        
        .csv-selection {
          margin: var(--space-6) 0;
          padding: var(--space-4);
          background: var(--color-neutral-50);
          border-radius: var(--radius-lg);
          border: 1px solid var(--color-neutral-200);
        }
        
        .selection-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: var(--space-4);
          padding-bottom: var(--space-3);
          border-bottom: 1px solid var(--color-neutral-200);
        }
        
        .selection-title {
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-semibold);
          color: var(--color-neutral-700);
          margin: 0;
        }
        
        .select-all-btn {
          display: flex;
          align-items: center;
          gap: var(--space-2);
          padding: var(--space-2) var(--space-3);
          background: white;
          border: 1px solid var(--color-neutral-300);
          border-radius: var(--radius-md);
          color: var(--color-neutral-700);
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-medium);
          cursor: pointer;
          transition: all 0.2s ease-out;
        }
        
        .select-all-btn:hover {
          background: var(--color-neutral-100);
          border-color: var(--color-primary);
          color: var(--color-primary);
        }
        
        .company-selection-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
          gap: var(--space-2);
          max-height: 300px;
          overflow-y: auto;
          padding-right: var(--space-2);
        }
        
        .company-selection-item {
          display: flex;
          align-items: center;
          gap: var(--space-3);
          padding: var(--space-3);
          background: white;
          border: 1px solid var(--color-neutral-200);
          border-radius: var(--radius-md);
          cursor: pointer;
          transition: all 0.2s ease-out;
        }
        
        .company-selection-item:hover {
          border-color: var(--color-primary);
          box-shadow: 0 2px 8px rgba(0, 82, 255, 0.1);
        }
        
        .company-selection-item.selected {
          background: rgba(0, 82, 255, 0.05);
          border-color: var(--color-primary);
        }
        
        .selection-checkbox {
          flex-shrink: 0;
        }
        
        .company-selection-item .company-name {
          flex: 1;
          font-size: var(--font-size-sm);
          font-weight: var(--font-weight-medium);
          color: var(--color-neutral-800);
          line-height: 1.4;
        }
        
        .company-selection-item.selected .company-name {
          color: var(--color-primary);
        }
        
        .selection-summary {
          margin-top: var(--space-4);
          padding-top: var(--space-3);
          border-top: 1px solid var(--color-neutral-200);
          text-align: center;
        }
        
        .error-message {
          display: flex;
          align-items: center;
          gap: var(--space-3);
          padding: var(--space-4);
          background: rgba(255, 75, 75, 0.1);
          border: 1px solid var(--color-distress);
          border-radius: var(--radius-lg);
          color: var(--color-distress);
          margin-top: var(--space-4);
        }
        
        .input-features {
          margin-top: var(--space-16);
        }
        
        .feature-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: var(--space-6);
        }
        
        .feature-card {
          text-align: center;
          padding: var(--space-6);
        }
        
        .feature-icon {
          width: 60px;
          height: 60px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto var(--space-4);
          color: white;
        }
        
        .feature-card h3 {
          font-size: var(--font-size-lg);
          font-weight: var(--font-weight-semibold);
          margin-bottom: var(--space-2);
          color: var(--color-neutral-900);
        }
        
        .feature-card p {
          color: var(--color-neutral-600);
          font-size: var(--font-size-sm);
        }
        
        @media (max-width: 768px) {
          .input-title {
            font-size: var(--font-size-2xl);
          }
          
          .input-subtitle {
            font-size: var(--font-size-base);
          }
          
          .feature-grid {
            grid-template-columns: 1fr;
            gap: var(--space-8);
          }
          
          .tab {
            font-size: var(--font-size-sm);
            padding: var(--space-3) var(--space-4);
          }
          
          .tab-content {
            padding: var(--space-6);
          }
          
          .company-selection-grid {
            grid-template-columns: 1fr;
            max-height: 250px;
          }
          
          .selection-header {
            flex-direction: column;
            align-items: flex-start;
            gap: var(--space-2);
          }
          
          .select-all-btn {
            align-self: flex-end;
          }
        }
        
        @media (max-width: 480px) {
          .input-title {
            font-size: var(--font-size-xl);
          }
          
          .dropzone {
            padding: var(--space-6);
          }
          
          .csv-selection {
            padding: var(--space-3);
          }
        }
      `}</style>
    </section>
  );
};

export default InputSection;
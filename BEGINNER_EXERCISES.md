# 🎓 Beginner Engineer Exercises

*Use these exercises to learn the codebase hands-on!*

## 📋 Exercise 1: Understanding the Data Flow

### Step 1: Start the Application
```bash
npm run dev:full
```

### Step 2: Open Two Browser Tabs
- **Tab 1**: http://localhost:3000 (Frontend - The "Reception Desk")
- **Tab 2**: http://localhost:3001/api/health (Backend - Check if "Hospital" is running)

### Step 3: Analyze a Company
1. Go to Tab 1 (Frontend)
2. Enter "MSFT" in the company input
3. Click "Analyze"
4. Watch the browser developer console (F12) to see API calls

### Step 4: Understand What Happened
When you clicked "Analyze", here's the journey (like a patient visiting the hospital):

```
1. 🚪 Reception (Frontend) received "MSFT"
2. 📞 Called the API: POST /api/analysis/analyze
3. 🔍 Data Service searched for Microsoft's financial data
4. 🧮 Calculator Service computed financial ratios
5. 🤖 AI Service generated insights
6. 📋 Results sent back to display
```

## 📋 Exercise 2: Reading the Code

### Frontend Components (The Reception Desk)
Open these files and find the comments I added:

```bash
# Main app component
code frontend/src/App.js

# Input form where users enter companies
code frontend/src/components/InputSection.js

# Display component for results
code frontend/src/components/CompanyCard.js
```

**What to look for:**
- How does `InputSection.js` send data to the backend?
- How does `CompanyCard.js` display the financial health?
- Can you find the API call in the code?

### Backend Services (The Laboratory)
```bash
# The main "lab" that gets financial data
code services/financialDataService.js

# The "analyzer" that calculates risk scores
code services/ratioCalculatorService.js

# The "AI doctor" that provides insights
code services/aiAnalysisService.js
```

**What to look for:**
- Find the `resolveCompanyTicker()` function - this finds companies
- Find the `calculateAltmanZScore()` function - this calculates risk
- Find the `generateAnalysis()` function - this creates AI insights

## 📋 Exercise 3: Making Your First Change

### Change the App Title
1. Open `frontend/src/components/Header.js`
2. Find this line:
```javascript
<h1>Financial Risk Analyzer</h1>
```
3. Change it to:
```javascript
<h1>🏥 Financial Health Checker - By [Your Name]</h1>
```
4. Save the file and watch it update in the browser automatically!

### Add a Console Log
1. Open `routes/analysis.js`
2. Find line ~55 where it says `console.log('Starting analysis for companies:', companies);`
3. Add this line right after it:
```javascript
console.log('🩺 Hospital is examining these patients:', companies);
```
4. Save and test with a company - you'll see your message in the terminal!

## 📋 Exercise 4: Understanding API Endpoints

### Test the Health Check
```bash
curl http://localhost:3001/api/health
```
You should see: `{"status":"healthy","timestamp":"..."}`

### Test Company Search
```bash
curl "http://localhost:3001/api/company/search/microsoft"
```

### Understanding Rate Limits
The 429 errors you saw are normal! It means:
- We've used up our daily "lab tests" (API calls)
- The financial data providers limit how many requests we can make
- This is like a doctor's office having limited appointment slots

**Solutions:**
- Wait for rate limits to reset (usually next day)
- Use different test companies
- Get additional API keys for higher limits

## 📋 Exercise 5: Create Test Data

### Make a Test CSV File
Create `test-companies.csv`:
```csv
Company
MSFT
GOOGL
TSLA
NVDA
AMD
```

### Test Batch Upload
1. Go to http://localhost:3000
2. Click "Batch Upload" tab
3. Upload your CSV file
4. Watch the company selection interface work!

## 🎯 Learning Goals

After these exercises, you should understand:

### 🏗️ Architecture
- **Frontend (React)** = User interface / Reception desk
- **Backend (Express)** = API server / Hospital coordinator  
- **Services** = Specialized departments (lab, analysis, AI)
- **Routes** = Communication channels between frontend/backend

### 📊 Data Flow
- User input → API call → Data fetching → Analysis → Results display
- Like: Patient check-in → Medical tests → Doctor analysis → Diagnosis report

### 🔧 Technologies
- **React** = Frontend framework for building interfaces
- **Express.js** = Backend framework for handling API requests
- **Axios** = Library for making HTTP requests
- **OpenAI** = AI service for generating insights

## 🚀 Next Week Challenges

### Beginner Challenges
1. Change the color scheme of the app
2. Add your name to the footer
3. Modify the loading screen text
4. Add a new console.log message somewhere

### Intermediate Challenges  
1. Add a new financial ratio calculation
2. Modify the AI prompt to include your insights
3. Add error handling for a specific case
4. Create a new React component

### Advanced Challenges
1. Add a new API endpoint
2. Integrate with a new financial data source
3. Add data visualization charts
4. Implement user authentication

## 🤝 Getting Help

### Questions to Ask:
- "How does this component get its data?"
- "What happens when this function is called?"
- "Where is this data coming from?"
- "How do I test this change?"

### Debugging Tips:
- Use `console.log()` to track data flow
- Check browser Developer Tools (F12)
- Read error messages carefully
- Compare working code with broken code

Remember: **Every expert was once a beginner!** 🌟

---

*Happy coding! Use the main documentation.md for reference and these exercises for hands-on practice.*
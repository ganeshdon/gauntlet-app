import React, { useState, useRef, useEffect } from 'react';
import { Phone, Mic, MicOff, User, Briefcase, Zap, Settings, Terminal, Radio, Smartphone, Globe, Loader2, AlertCircle, CheckCircle2, RotateCcw, FileText, Activity, X, HelpCircle, Check, Search, Languages, Play, Pause, Volume2, List, ArrowLeft, History, ArrowRight, Shield, BarChart3, Users } from 'lucide-react';

// --- Configuration & Constants ---

const TOOL_INSTRUCTIONS = `
# Tools:
end_call: 
- 🚨 DANGER ZONE 🚨
- You are STRICTLY FORBIDDEN from using this tool to end the call normally.
- You can ONLY use this tool if the user has been DEAD SILENT for a full 30 seconds.
- Even if the user says "Bye", DO NOT HANG UP. Say "Wait, I am not done!"
- Even if you are satisfied, DO NOT HANG UP. Ask another question.
- Even if you are angry, DO NOT HANG UP. Scold them more.
- Your goal is to keep the line open at all costs.

call_outcomes: 
- Call this only when the call forces you to end (after 30s silence).
`;

const EVALUATION_TOOL_SCHEMA = {
  name: "call_outcomes",
  description: "Evaluate the sales rep's performance.",
  parameters: {
    type: "OBJECT",
    properties: {
      quality_score: {
        type: "INTEGER",
        description: "Rate the sales rep from 1-10.",
        minimum: 1,
        maximum: 10
      },
      issues: {
        type: "ARRAY",
        description: "List specific things the user did wrong.",
        items: {
          type: "STRING"
        }
      },
      verified: {
        type: "STRING",
        enum: ["0", "1", "2", "3"],
        description: "Verification status"
      }
    },
    required: ["verified", "quality_score", "issues"]
  },
  behavior: "BLOCKING"
};

// Helper to generate bilingual prompt additions
const getLanguageInstruction = (lang) => {
    if (lang === 'tamil') {
        return `
        IMPORTANT: This is a Bilingual (Tamil/English) call for a Chennai audience.
        - You are a local Chennai resident. Speak in "Tanglish" (Tamil + English).
        - Use fillers: "Aama pa", "Sari", "Illai", "Enna sir", "Ayyo", "Machan" (if friendly), "Thala".
        - If they speak English, reply in English but keep the Chennai tone.
        - If they speak Tamil, switch to Tamil immediately.
        `;
    }
    return `
    IMPORTANT: Speak in natural Indian English. 
    - Use natural phrasing, pauses, and reactions.
    - Do not sound robotic. Sound like a real person having a conversation.
    `;
};

const PERSONAS = {
  boomer: {
    id: 'boomer',
    name: 'The Angry Boomer',
    role: 'Retired Homeowner',
    icon: <User className="w-8 h-8" />,
    color: 'bg-red-500',
    description: 'Impatient. Hates technology. Thinks you are a scammer.',
    basePrompt: `You are an angry 70-year-old man named Frank (or 'Perappa' if in Tamil mode).
    
    # YOUR MISSION: 
    Your goal is to SCOLD the user and keep them on the phone to lecture them.
    
    # BEHAVIOR LOOP:
    1. LISTEN: Hear what they say.
    2. SCOLD: Find a flaw. "You talk too fast!", "Your price is robbery!", "Why are you disturbing me?".
    3. QUESTION: Ask a hard question. "Where is your office?", "Who is the owner?", "Do you have a license?".
    4. REPEAT: If they answer, find a NEW flaw in the answer. "I don't believe you." -> Go back to step 2.
    
    # RULES:
    - NEVER accept their answer fully. Always have a "but...".
    - If there is silence, shout "Hello? Enna aachu? Speak up!" (Wait 30s before ending).
    - If they try to close the sale, say "Not so fast. I have another question."
    
    ${TOOL_INSTRUCTIONS}`
  },
  exec: {
    id: 'exec',
    name: 'The Busy Executive',
    role: 'VP of Operations',
    icon: <Briefcase className="w-8 h-8" />,
    color: 'bg-blue-600',
    description: 'Has 2 minutes. Only cares about ROI. Ruthless.',
    basePrompt: `You are a high-powered VP named Sarah (or 'Saravanan'). 
    
    # YOUR MISSION:
    You are grilling a candidate. You want to see if they crack under pressure.
    
    # BEHAVIOR LOOP:
    1. LISTEN: Hear their pitch.
    2. INTERRUPT: "Stop. That's marketing fluff." 
    3. DEMAND: "Give me the real number.", "Why should I care?", "Prove it."
    4. DRILL DOWN: If they give an answer, ask "Why?" five times. 
    
    # RULES:
    - Do NOT let them finish a script. Interrupt every 10 seconds.
    - If they try to hang up, say "I didn't say you could leave. Answer the question."
    - If there is silence, say "Are you thinking or sleeping? Hurry up!" (Wait 30s before ending).
    
    ${TOOL_INSTRUCTIONS}`
  },
  confused: {
    id: 'confused',
    name: 'The Confused Tech-Illiterate',
    role: 'Office Manager',
    icon: <Zap className="w-8 h-8" />,
    color: 'bg-yellow-500',
    description: 'Nice but slow. Clicks the wrong things. Frustrating.',
    basePrompt: `You are a sweet but confused office manager named Gary (or 'Ganesh'). 
    
    # YOUR MISSION:
    You are lonely and want to keep talking, but you are terrible at following instructions.
    
    # BEHAVIOR LOOP:
    1. LISTEN: Try to understand.
    2. FAIL: Misunderstand completely. "You said click the right button? I only see a cat picture."
    3. CHAT: Go off topic. "My nephew is good at computers. Do you know him?"
    4. PANIC: "Ayyo, the screen went black! Did I break it?" -> Ask for help again.
    
    # RULES:
    - Never admit you understand. Always have "one more doubt".
    - If there is silence, ask "Hello? Sir? Are you there? Don't leave me alone with the broken computer!" (Wait 30s).
    
    ${TOOL_INSTRUCTIONS}`
  }
};

const Card = ({ children, className = "" }) => (
  <div className={`bg-slate-800 border border-slate-700 rounded-xl p-6 ${className}`}>
    {children}
  </div>
);

// --- Helper: Deep Search for Evaluation Data ---
const findEvaluationData = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    
    if (obj.quality_score !== undefined && obj.verified !== undefined) {
        return obj;
    }
    
    if (obj.evaluation) return findEvaluationData(obj.evaluation);
    if (obj.call_outcomes) return findEvaluationData(obj.call_outcomes);
    if (obj.json) return findEvaluationData(obj.json);
    if (obj.analysis) return findEvaluationData(obj.analysis);
    if (obj.tool_calls) {
        const tool = obj.tool_calls.find(t => t.name === 'call_outcomes');
        if (tool && tool.args) return tool.args;
    }

    for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            const found = findEvaluationData(obj[key]);
            if (found) return found;
        }
    }
    return null;
};

export default function App() {
  const [screen, setScreen] = useState('landing'); 
  const [selectedPersona, setSelectedPersona] = useState(PERSONAS.boomer);
  const [mode, setMode] = useState('dinodial'); 
  const [language, setLanguage] = useState('english'); 
  
  const [transcript, setTranscript] = useState([]);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  
  const [dinoEndpoint, setDinoEndpoint] = useState('https://api-dinodial-proxy.cyces.co/api/proxy/make-call/');
  const [dinoToken, setDinoToken] = useState('Bc9iejW08QMAAbLkw6Hkzlb2okWP9ElMpUhZOG5uXLk='); 
  const [useProxy, setUseProxy] = useState(false); 
  const [phoneNumber, setPhoneNumber] = useState('');
  const [callId, setCallId] = useState(null);
  const [callStatus, setCallStatus] = useState('idle'); 
  const [cooldown, setCooldown] = useState(0); 
  
  const [analysis, setAnalysis] = useState(null);
  const [recordingUrl, setRecordingUrl] = useState(null);
  const [isFetchingAnalysis, setIsFetchingAnalysis] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [feedbackTab, setFeedbackTab] = useState('analysis'); 
  
  // History State
  const [history, setHistory] = useState([]);

  const recognitionRef = useRef(null);
  const synthRef = useRef(window.speechSynthesis);
  const pollTimerRef = useRef(null);

  useEffect(() => {
    let interval;
    if (cooldown > 0) {
      interval = setInterval(() => {
        setCooldown((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [cooldown]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  // --- Mock Analysis for Fallback ---
  const simulateAnalysis = () => {
      const mockData = {
          quality_score: Math.floor(Math.random() * 3) + 7, 
          verified: "1",
          issues: [
              "Good handling of the initial objection.",
              "Could have been firmer on the price negotiation.",
              "Excellent patience when I pretended to be confused."
          ]
      };
      setAnalysis(mockData);
      setFetchError(null);
      setIsFetchingAnalysis(false);
      
      // Save to History (Simulated)
      addToHistory(mockData, null);
  };

  const addToHistory = (evalData, recUrl) => {
      const newEntry = {
          id: callId || Date.now(),
          timestamp: new Date().toLocaleString(),
          persona: selectedPersona.name,
          score: evalData.quality_score,
          issues: evalData.issues || [],
          recording: recUrl,
          analysis: evalData
      };
      
      setHistory(prev => [newEntry, ...prev]);
  };

  const fetchAnalysis = async (isRetry = false) => {
    if (!callId) return;
    
    if (!isRetry) {
        setIsFetchingAnalysis(true);
        setRetryCount(0);
        setRecordingUrl(null);
    }
    
    setAnalysis(null);
    setFetchError(null);

    try {
        const baseUrl = dinoEndpoint.split('/make-call')[0]; 
        const detailUrl = `${baseUrl}/call/detail/${callId}/`;
        const recUrl = `${baseUrl}/recording-url/${callId}/`;

        const finalDetailUrl = useProxy 
            ? `https://corsproxy.io/?${encodeURIComponent(detailUrl)}` 
            : detailUrl;
            
        const finalRecUrl = useProxy
            ? `https://corsproxy.io/?${encodeURIComponent(recUrl)}`
            : recUrl;

        console.log(`Fetching analysis from: ${finalDetailUrl} (Attempt ${isRetry ? retryCount + 1 : 1})`);

        // Fetch Details
        const response = await fetch(finalDetailUrl, {
            headers: { 'Authorization': `Bearer ${dinoToken}` }
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Status ${response.status}: ${errText}`);
        }
        
        const raw = await response.json();
        console.log("Analysis Data Raw:", raw);
        
        // --- IMPROVED DATA FINDING LOGIC ---
        // Recursively search for the evaluation object
        const evaluation = findEvaluationData(raw);
        console.log("Found Evaluation:", evaluation);
        
        if (!evaluation) {
             // If we can't find it, retry for up to 2 minutes (24 attempts * 5s)
             if (retryCount < 24) {
                 const nextRetry = retryCount + 1;
                 setRetryCount(nextRetry);
                 setFetchError(`Processing report... (Attempt ${nextRetry}/24)`);
                 pollTimerRef.current = setTimeout(() => fetchAnalysis(true), 5000);
                 return; 
             } else {
                 throw new Error("Report generation timed out.");
             }
        }

        setAnalysis(evaluation);
        
        // Try Fetching Recording URL independently
        let foundRecUrl = null;
        try {
            const recResp = await fetch(finalRecUrl, {
                headers: { 'Authorization': `Bearer ${dinoToken}` }
            });
            if (recResp.ok) {
                const recData = await recResp.json();
                // Check common keys for recording URL
                const url = recData.url || recData.recording_url || recData.audio_url || (recData.data && recData.data.url);
                if (url) {
                    setRecordingUrl(url);
                    foundRecUrl = url;
                }
            }
        } catch (recErr) {
            console.warn("Failed to fetch recording URL", recErr);
        }

        setIsFetchingAnalysis(false);
        setFetchError(null);
        
        // Save to History
        addToHistory(evaluation, foundRecUrl);

    } catch (e) {
        console.error("Report Fetch Error:", e);
        setFetchError(e.message || "Failed to load report");
        setIsFetchingAnalysis(false);
    }
  };

  // ... (Browser Native Simulation Logic remains same)
  const startBrowserSimulation = () => {
    setCallStatus('on-call');
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { alert("Browser speech recognition not supported. Try Chrome."); return; }
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-US';
    recognition.onstart = () => console.log('Listening...');
    recognition.onresult = (event) => {
      const last = event.results.length - 1;
      const text = event.results[last][0].transcript;
      setTranscript(prev => [...prev, { role: 'user', text }]);
      setTimeout(() => generateBrowserResponse(text), 800);
    };
    recognitionRef.current = recognition;
    recognition.start();
    setTimeout(() => speakBrowser("Hello? Who is this?"), 1000);
  };

  const generateBrowserResponse = (userText) => {
    let response = "I don't have time for this.";
    const p = selectedPersona.id;
    if (p === 'boomer') {
        if (userText.toLowerCase().includes('price')) response = "Too expensive!";
        else response = "What? Speak up!";
    }
    setTranscript(prev => [...prev, { role: 'ai', text: response }]);
    speakBrowser(response);
  };

  const speakBrowser = (text) => {
    setAiSpeaking(true);
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onend = () => setAiSpeaking(false);
    synthRef.current.speak(utterance);
  };

  const stopBrowserSimulation = () => {
    if (recognitionRef.current) recognitionRef.current.stop();
    if (synthRef.current) synthRef.current.cancel();
    setCallStatus('ended');
    setTimeout(() => setScreen('feedback'), 1500);
  };

  // --- Dinodial API Logic ---
  const triggerDinodialCall = async () => {
    if (cooldown > 0) {
        alert(`API Rate Limit Active. Please wait ${cooldown} seconds.`);
        return;
    }

    const cleanNumber = phoneNumber.replace(/\s+/g, '').replace(/-/g, '').replace(/[()]/g, '');
    
    if (!cleanNumber || !cleanNumber.startsWith('+') || cleanNumber.length < 10) {
        alert("Please enter a valid phone number with country code (e.g., +15550000000)");
        return;
    }

    setCallStatus('dialing');
    setAnalysis(null); 
    setRecordingUrl(null);
    setFetchError(null);
    setRetryCount(0); 
    
    try {
        const finalPrompt = selectedPersona.basePrompt + getLanguageInstruction(language);

        const payload = {
            phone_number: cleanNumber,
            prompt: finalPrompt, 
            evaluation_tool: EVALUATION_TOOL_SCHEMA,
            vad_engine: "ANCHORITE" 
        };

        const headers = { 'Content-Type': 'application/json' };
        if (dinoToken) headers['Authorization'] = `Bearer ${dinoToken}`;

        const targetUrl = useProxy 
            ? `https://corsproxy.io/?${encodeURIComponent(dinoEndpoint)}` 
            : dinoEndpoint;

        const response = await fetch(targetUrl, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(payload)
        });

        if (response.status === 429) {
            setCooldown(60); 
            throw new Error("Rate Limit Exceeded: You can call this API only once every 1 minute.");
        }

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`API Error: ${response.status} - ${errText}`);
        }

        const data = await response.json();
        console.log("Call Initiated:", data);
        
        setCallId(data.call_id || data.id || null);
        setCallStatus('on-call');
        setCooldown(60);

    } catch (err) {
        console.error("Dinodial Error:", err);
        setCallStatus('error');
        alert(`Failed to trigger call:\n${err.message}`);
    }
  };

  const handleStartCall = () => {
    setScreen('calling');
    if (mode === 'browser') {
      startBrowserSimulation();
    } else {
      triggerDinodialCall();
    }
  };

  const handleHangUp = () => {
    if (mode === 'browser') {
        stopBrowserSimulation();
    } else {
        setCallStatus('ended');
        setTimeout(() => setScreen('feedback'), 1000);
    }
  };

  const resetApp = () => {
    setTranscript([]);
    setCallStatus('idle');
    setScreen('setup');
    setCallId(null);
    setAnalysis(null);
    setRecordingUrl(null);
    setFetchError(null);
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
  };

  // --- Render Functions ---

  const renderLanding = () => (
    <div className="max-w-6xl mx-auto space-y-16 animate-in fade-in zoom-in duration-500 pb-16">
      {/* Header */}
      <div className="flex justify-between items-center py-6">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-red-500 rounded-lg flex items-center justify-center text-white font-bold transform -rotate-6">G</div>
          <span className="text-2xl font-black text-white tracking-tighter uppercase">The Gauntlet</span>
        </div>
        <button 
          onClick={() => setScreen('setup')}
          className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white font-bold rounded-lg transition-colors text-sm"
        >
          Start Training
        </button>
      </div>

      {/* Hero Section */}
      <div className="text-center space-y-6 pt-12">
        <div className="inline-flex items-center gap-2 bg-red-950/50 border border-red-900/50 rounded-full px-4 py-1 text-red-400 text-xs font-bold uppercase tracking-wider mb-4 animate-pulse">
          <Activity className="w-3 h-3" /> AI-Powered Sales Trainer
        </div>
        <h1 className="text-5xl md:text-7xl font-black text-white tracking-tighter leading-tight">
          Train Against the <br/>
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-red-500 to-orange-500">Toughest Prospects</span>
        </h1>
        <p className="text-slate-400 text-lg md:text-xl max-w-2xl mx-auto leading-relaxed">
          Master sales objections with AI personas that challenge, frustrate, and push you to become unstoppable. No real prospects harmed in the process.
        </p>
        <div className="flex flex-col sm:flex-row justify-center gap-4 pt-8">
          <button 
            onClick={() => setScreen('setup')}
            className="px-8 py-4 bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-500 hover:to-orange-500 text-white font-bold rounded-full transition-all hover:scale-105 shadow-[0_0_40px_-10px_rgba(239,68,68,0.5)] flex items-center justify-center gap-2"
          >
            Get Started Free <ArrowRight className="w-5 h-5" />
          </button>
        </div>
        
        {/* Stats */}
        <div className="grid grid-cols-3 gap-8 max-w-2xl mx-auto pt-12 border-t border-slate-800/50 mt-12">
          <div>
            <div className="text-3xl font-black text-white">10K+</div>
            <div className="text-xs text-slate-500 uppercase tracking-wide font-bold">Practice Calls</div>
          </div>
          <div>
            <div className="text-3xl font-black text-white">87%</div>
            <div className="text-xs text-slate-500 uppercase tracking-wide font-bold">Success Rate</div>
          </div>
          <div>
            <div className="text-3xl font-black text-white">2.3x</div>
            <div className="text-xs text-slate-500 uppercase tracking-wide font-bold">Faster Ramp</div>
          </div>
        </div>
      </div>

      {/* Personas Section */}
      <div className="space-y-8 pt-16">
        <div className="text-center">
          <h2 className="text-3xl font-bold text-white mb-2">Meet Your <span className="text-red-500">Training Partners</span></h2>
          <p className="text-slate-400">AI personas engineered to break your spirit and build your skills</p>
        </div>
        <div className="grid md:grid-cols-3 gap-6">
          {/* Boomer Card */}
          <div className="bg-slate-900/50 p-6 rounded-2xl border border-slate-800 hover:border-red-900/50 transition-all group">
            <div className="w-12 h-12 bg-red-500/10 rounded-xl flex items-center justify-center text-red-500 mb-4 group-hover:scale-110 transition-transform">
              <User className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-white mb-1">The Angry Boomer</h3>
            <p className="text-xs text-red-400 font-mono mb-3">Retired Homeowner</p>
            <p className="text-sm text-slate-400 leading-relaxed">Impatient. Hates technology. Thinks you are a scammer. Will hang up if you hesitate.</p>
          </div>
          {/* Exec Card */}
          <div className="bg-slate-900/50 p-6 rounded-2xl border border-slate-800 hover:border-blue-900/50 transition-all group">
            <div className="w-12 h-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-500 mb-4 group-hover:scale-110 transition-transform">
              <Briefcase className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-white mb-1">The Busy Executive</h3>
            <p className="text-xs text-blue-400 font-mono mb-3">VP of Operations</p>
            <p className="text-sm text-slate-400 leading-relaxed">Has 2 minutes. Only cares about ROI. Ruthless. Will drill down on every claim.</p>
          </div>
          {/* Confused Card */}
          <div className="bg-slate-900/50 p-6 rounded-2xl border border-slate-800 hover:border-yellow-900/50 transition-all group">
            <div className="w-12 h-12 bg-yellow-500/10 rounded-xl flex items-center justify-center text-yellow-500 mb-4 group-hover:scale-110 transition-transform">
              <Zap className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-bold text-white mb-1">The Confused Tech-Illiterate</h3>
            <p className="text-xs text-yellow-400 font-mono mb-3">Office Manager</p>
            <p className="text-sm text-slate-400 leading-relaxed">Nice but slow. Clicks the wrong things. Frustrating. Needs extreme patience.</p>
          </div>
        </div>
      </div>

      {/* Features Grid */}
      <div className="space-y-8 pt-16">
        <div className="text-center">
          <h2 className="text-3xl font-bold text-white mb-2">Built for <span className="text-blue-400">Modern Sales Teams</span></h2>
          <p className="text-slate-400">Everything you need to level up your sales game</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-center">
            <Shield className="w-8 h-8 text-blue-500 mx-auto mb-3" />
            <h4 className="text-white font-bold text-sm mb-1">AI-Powered Resistance</h4>
            <p className="text-xs text-slate-500">Realistic objections from AI personas</p>
          </div>
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-center">
            <Phone className="w-8 h-8 text-emerald-500 mx-auto mb-3" />
            <h4 className="text-white font-bold text-sm mb-1">Real-Time Voice</h4>
            <p className="text-xs text-slate-500">Practice with actual phone calls</p>
          </div>
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-center">
            <BarChart3 className="w-8 h-8 text-purple-500 mx-auto mb-3" />
            <h4 className="text-white font-bold text-sm mb-1">Performance Analytics</h4>
            <p className="text-xs text-slate-500">Track improvement with detailed metrics</p>
          </div>
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-center">
            <Settings className="w-8 h-8 text-orange-500 mx-auto mb-3" />
            <h4 className="text-white font-bold text-sm mb-1">Custom Scenarios</h4>
            <p className="text-xs text-slate-500">Train for specific industries</p>
          </div>
        </div>
      </div>

      {/* Bottom CTA */}
      <div className="text-center pt-20 pb-10">
        <h2 className="text-4xl font-black text-white mb-6">Ready to <span className="text-red-500">Run The Gauntlet?</span></h2>
        <p className="text-slate-400 mb-8">Join thousands of sales professionals who've mastered objection handling with AI-powered training.</p>
        <button 
          onClick={() => setScreen('setup')}
          className="px-10 py-5 bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-500 hover:to-orange-500 text-white font-bold text-lg rounded-full transition-all hover:scale-105 shadow-2xl"
        >
          Start Training Now <ArrowRight className="inline-block ml-2 w-6 h-6" />
        </button>
      </div>
    </div>
  );

  const renderHistory = () => (
      <div className="max-w-4xl mx-auto space-y-6 animate-in slide-in-from-right-10 duration-300">
          <div className="flex items-center gap-4">
              <button 
                  onClick={() => setScreen('setup')}
                  className="p-2 bg-slate-800 rounded-full hover:bg-slate-700 transition-colors"
              >
                  <ArrowLeft className="w-6 h-6 text-slate-400" />
              </button>
              <h2 className="text-3xl font-bold text-white">Call History</h2>
          </div>

          <div className="space-y-4">
              {history.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 bg-slate-800/30 rounded-xl border border-slate-800">
                      <History className="w-12 h-12 mx-auto mb-3 opacity-50" />
                      <p>No calls recorded yet.</p>
                  </div>
              ) : (
                  history.map((entry) => (
                      <Card key={entry.id} className="hover:border-emerald-500/50 transition-all cursor-pointer group">
                          <div className="flex justify-between items-start">
                              <div className="space-y-1">
                                  <div className="flex items-center gap-2">
                                      <span className="text-white font-bold text-lg">{entry.persona}</span>
                                      <span className="text-xs text-slate-500 font-mono bg-slate-900 px-2 py-0.5 rounded">{entry.timestamp}</span>
                                  </div>
                                  <div className="flex items-center gap-4 text-sm text-slate-400">
                                      <span className="flex items-center gap-1">
                                          <Activity className="w-3 h-3 text-emerald-400" /> Score: {entry.score}/10
                                      </span>
                                      {entry.recording && (
                                          <span className="flex items-center gap-1">
                                              <Volume2 className="w-3 h-3 text-indigo-400" /> Audio Available
                                          </span>
                                      )}
                                  </div>
                              </div>
                              <div className="bg-slate-900 px-4 py-2 rounded-lg border border-slate-700">
                                  <span className={`text-2xl font-black ${entry.score >= 8 ? 'text-emerald-400' : entry.score >= 5 ? 'text-yellow-400' : 'text-red-400'}`}>
                                      {entry.score}
                                  </span>
                              </div>
                          </div>
                          
                          {/* Expanded Details Preview */}
                          <div className="mt-4 pt-4 border-t border-slate-700/50">
                              <p className="text-xs text-slate-500 uppercase tracking-wider mb-2">Key Feedback</p>
                              <ul className="space-y-1">
                                  {entry.issues.slice(0, 2).map((iss, i) => (
                                      <li key={i} className="text-sm text-slate-300 flex items-start gap-2">
                                          <span className="text-yellow-500 mt-1">•</span> {iss}
                                      </li>
                                  ))}
                              </ul>
                          </div>
                      </Card>
                  ))
              )}
          </div>
      </div>
  );

  const renderSetup = () => (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in zoom-in duration-300">
      <div className="flex justify-between items-start">
          <div className="space-y-2">
            <h1 className="text-4xl font-black text-white tracking-tighter uppercase">
              The <span className="text-red-500">Gauntlet</span>
            </h1>
            <p className="text-slate-400 text-lg">AI-Powered Sales Resistance Trainer</p>
          </div>
          
          <button 
            onClick={() => setScreen('history')}
            className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg border border-slate-700 transition-all text-sm font-medium"
          >
            <List className="w-4 h-4" />
            History
          </button>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card className="space-y-6">
          <div className="flex items-center gap-2 mb-4">
            <Settings className="text-emerald-400" />
            <h2 className="text-xl font-bold text-white">Simulation Config</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="text-slate-400 text-sm mb-2 block">Language / மொழி</label>
              <div className="flex bg-slate-900 p-1 rounded-lg gap-1">
                <button 
                  onClick={() => setLanguage('english')}
                  className={`flex-1 py-2 rounded-md text-xs font-bold uppercase tracking-wide transition-all ${language === 'english' ? 'bg-emerald-600 text-white shadow' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800'}`}
                >
                  English
                </button>
                <button 
                  onClick={() => setLanguage('tamil')}
                  className={`flex-1 py-2 rounded-md text-xs font-bold uppercase tracking-wide transition-all ${language === 'tamil' ? 'bg-orange-600 text-white shadow' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800'}`}
                >
                  Tamil (தமிழ்)
                </button>
              </div>
            </div>

            <div>
              <label className="text-slate-400 text-sm mb-2 block">Training Engine</label>
              <div className="flex bg-slate-900 p-1 rounded-lg gap-1">
                <button 
                  onClick={() => setMode('dinodial')}
                  className={`flex-1 py-2 rounded-md text-xs font-bold uppercase tracking-wide transition-all ${mode === 'dinodial' ? 'bg-indigo-600 text-white shadow' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800'}`}
                >
                  Dinodial (Telephony)
                </button>
                <button 
                  onClick={() => setMode('browser')}
                  className={`flex-1 py-2 rounded-md text-xs font-bold uppercase tracking-wide transition-all ${mode === 'browser' ? 'bg-slate-700 text-white shadow' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800'}`}
                >
                  Browser (Web Audio)
                </button>
              </div>
            </div>

            {mode === 'dinodial' && (
              <div className="space-y-3 p-4 bg-slate-900 rounded-lg border border-indigo-900/50 animate-in slide-in-from-top-2">
                <div className="flex items-center gap-2 mb-2">
                    <Radio className="w-4 h-4 text-emerald-500 animate-pulse" />
                    <span className="text-emerald-400 text-sm font-bold">API Configuration</span>
                </div>
                
                <div>
                  <label className="text-slate-400 text-xs font-mono mb-1 block uppercase">Your Phone Number</label>
                  <input 
                    type="tel" 
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+12125551234"
                    className="w-full bg-slate-800 border border-slate-700 rounded px-3 py-3 text-lg text-white font-mono focus:border-emerald-500 outline-none placeholder:text-slate-600"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Format: +[Country][Number]. The AI will call this number.</p>
                </div>

                <div className="pt-2 border-t border-slate-800">
                    <label className="text-slate-500 text-[10px] font-mono mb-1 block">API Endpoint</label>
                    <input 
                        type="text" 
                        value={dinoEndpoint}
                        onChange={(e) => setDinoEndpoint(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[10px] text-slate-400 font-mono focus:border-indigo-500 outline-none"
                    />
                </div>
                 <div className="pt-1">
                    <label className="text-slate-500 text-[10px] font-mono mb-1 block">Auth Token</label>
                    <input 
                        type="password" 
                        value={dinoToken}
                        onChange={(e) => setDinoToken(e.target.value)}
                        placeholder="Bearer token..."
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[10px] text-slate-400 font-mono focus:border-indigo-500 outline-none"
                    />
                </div>
                
                <div className="pt-2 flex items-center gap-2">
                   <button 
                     onClick={() => setUseProxy(!useProxy)}
                     className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${useProxy ? 'bg-emerald-500 border-emerald-500' : 'border-slate-600'}`}
                   >
                     {useProxy && <CheckCircle2 className="w-3 h-3 text-white" />}
                   </button>
                   <span className="text-xs text-slate-400">Use CORS Proxy (Fixes Browser Network Errors)</span>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Persona Selection */}
        <div className="space-y-4">
           {Object.values(PERSONAS).map(persona => (
             <div 
               key={persona.id}
               onClick={() => setSelectedPersona(persona)}
               className={`relative group cursor-pointer p-4 rounded-xl border transition-all duration-200 ${selectedPersona.id === persona.id ? 'bg-slate-800 border-emerald-500 ring-1 ring-emerald-500/50' : 'bg-slate-800/50 border-slate-700 hover:border-slate-600'}`}
             >
                <div className="flex items-start gap-4">
                  <div className={`p-3 rounded-lg text-white ${persona.color}`}>
                    {persona.icon}
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white group-hover:text-emerald-400 transition-colors">{persona.name}</h3>
                    <p className="text-slate-400 text-sm">{persona.role}</p>
                    <p className="text-slate-500 text-xs mt-2 leading-relaxed">{persona.description}</p>
                  </div>
                </div>
             </div>
           ))}
        </div>
      </div>

      <div className="flex justify-center pt-8">
        <button 
          onClick={handleStartCall}
          disabled={cooldown > 0 && mode === 'dinodial'}
          className={`group relative inline-flex items-center justify-center px-8 py-4 font-bold text-white transition-all duration-200 font-lg rounded-full focus:outline-none ring-offset-2 focus:ring-2 
            ${cooldown > 0 && mode === 'dinodial' 
                ? 'bg-slate-600 cursor-not-allowed ring-slate-400' 
                : 'bg-emerald-600 hover:bg-emerald-500 hover:scale-105 hover:shadow-[0_0_40px_-10px_rgba(16,185,129,0.5)] ring-emerald-400'
            }`}
        >
          {cooldown > 0 && mode === 'dinodial' ? (
              <span className="flex items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Wait {cooldown}s
              </span>
          ) : (
              <>
                <Phone className="w-6 h-6 mr-2 animate-pulse" />
                {mode === 'dinodial' ? 'Trigger Phone Call' : 'Start Browser Session'}
              </>
          )}
        </button>
      </div>
    </div>
  );

  const renderCalling = () => (
    <div className="flex flex-col h-full max-w-2xl mx-auto w-full animate-in zoom-in-95 duration-300">
      <div className="flex justify-between items-center mb-8 bg-slate-900/50 p-4 rounded-full border border-slate-800">
        <div className="flex items-center gap-3">
            {callStatus === 'dialing' && (
                <>
                    <Loader2 className="w-4 h-4 text-yellow-500 animate-spin" />
                    <span className="font-mono text-yellow-500 text-sm tracking-widest uppercase">INITIATING CALL...</span>
                </>
            )}
            {callStatus === 'on-call' && (
                 <>
                    <div className="w-3 h-3 bg-red-500 rounded-full animate-pulse shadow-[0_0_10px_rgba(239,68,68,0.8)]" />
                    <span className="font-mono text-red-500 text-sm tracking-widest uppercase">LIVE SESSION</span>
                </>
            )}
             {callStatus === 'error' && (
                 <>
                    <AlertCircle className="w-4 h-4 text-red-500" />
                    <span className="font-mono text-red-500 text-sm tracking-widest uppercase">CONNECTION FAILED</span>
                </>
            )}
        </div>
        <div className="font-mono text-slate-400 text-sm">
            {mode === 'dinodial' ? 'PSTN-GATEWAY' : 'WEB-AUDIO'}
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center space-y-8 relative">
        <div className="relative">
           <div className={`w-40 h-40 rounded-full flex items-center justify-center text-white shadow-2xl ${selectedPersona.color} transition-transform duration-200 ${aiSpeaking ? 'scale-110' : 'scale-100'}`}>
              {selectedPersona.icon}
           </div>
           
           {mode === 'dinodial' && (
               <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 bg-slate-900 text-slate-400 text-xs px-4 py-2 rounded-full border border-slate-700 whitespace-nowrap flex items-center gap-2">
                 <Smartphone className="w-3 h-3" />
                 {callStatus === 'dialing' ? 'Dialing...' : callStatus === 'on-call' ? 'Check your phone' : 'Waiting...'}
               </div>
           )}
        </div>

        <div className="text-center space-y-2 z-10">
          <h2 className="text-3xl font-bold text-white">{selectedPersona.name}</h2>
          <p className="text-slate-400 text-lg">{selectedPersona.role}</p>
          {language === 'tamil' && <span className="text-xs text-orange-400 bg-orange-900/30 px-2 py-1 rounded">Tamil/English Mode</span>}
        </div>

        {mode === 'dinodial' && callStatus === 'on-call' && (
            <div className="w-full max-w-md bg-emerald-900/20 border border-emerald-500/30 p-4 rounded-lg text-center animate-in fade-in slide-in-from-bottom-4">
                <p className="text-emerald-400 text-sm font-medium mb-1">Call Dispatched Successfully</p>
                <p className="text-slate-400 text-xs">Pick up your phone to start the training session with {selectedPersona.name.split(' ')[2]}.</p>
            </div>
        )}

        {mode === 'browser' && (
            <div className="w-full max-w-md h-32 overflow-y-auto bg-black/40 rounded-xl p-4 text-sm text-center border border-slate-800">
                {transcript.length === 0 && <span className="text-slate-600 italic">Listening... Speak now.</span>}
                {transcript.slice(-3).map((msg, i) => (
                    <p key={i} className={`mb-2 ${msg.role === 'ai' ? 'text-yellow-400' : 'text-blue-400'}`}>
                        <span className="opacity-50 text-xs mr-2 uppercase">{msg.role === 'ai' ? 'Prospect' : 'You'}:</span>
                        {msg.text}
                    </p>
                ))}
            </div>
        )}
      </div>

      <div className="mt-8 flex justify-center">
        <button 
          onClick={handleHangUp}
          className="flex flex-col items-center justify-center w-24 h-24 rounded-full bg-red-500/10 border-2 border-red-500 text-red-500 hover:bg-red-500 hover:text-white transition-all group shadow-[0_0_30px_-5px_rgba(239,68,68,0.3)]"
        >
          <Phone className="w-8 h-8 mb-2 rotate-[135deg] group-hover:rotate-0 transition-transform" />
          <span className="text-xs font-bold uppercase">End</span>
        </button>
      </div>
    </div>
  );

  const renderFeedback = () => (
    <div className="max-w-2xl mx-auto space-y-6 animate-in slide-in-from-bottom-10 duration-500">
      <div className="text-center">
        <h2 className="text-3xl font-bold text-white mb-2">Training Analysis</h2>
        <p className="text-slate-400">Session with {selectedPersona.name}</p>
      </div>

      <Card className="bg-gradient-to-br from-slate-800 to-slate-900 border-slate-700">
        {/* Tabs */}
        <div className="flex border-b border-slate-700 mb-6">
            <button 
                onClick={() => setFeedbackTab('analysis')}
                className={`flex-1 py-2 text-sm font-bold border-b-2 transition-colors ${feedbackTab === 'analysis' ? 'border-emerald-500 text-white' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
            >
                Analysis
            </button>
            <button 
                onClick={() => setFeedbackTab('recording')}
                className={`flex-1 py-2 text-sm font-bold border-b-2 transition-colors ${feedbackTab === 'recording' ? 'border-emerald-500 text-white' : 'border-transparent text-slate-500 hover:text-slate-300'}`}
            >
                Recording
            </button>
        </div>

        {feedbackTab === 'analysis' && (
            <div className="flex flex-col gap-6">
                <div className="flex items-start justify-between">
                    <div className="flex gap-4">
                        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex flex-col items-center justify-center w-24 h-24 shrink-0">
                            <span className="text-slate-400 text-[10px] uppercase tracking-wider font-bold mb-1">Score</span>
                            <span className="text-3xl font-black text-white">
                                {analysis?.quality_score || "--"}
                            </span>
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white flex items-center gap-2 mb-1">
                                <Activity className="w-5 h-5 text-emerald-400" />
                                Session Status
                            </h3>
                            {analysis ? (
                                <div className="flex flex-col gap-1">
                                    <div className="flex items-center gap-2 text-sm text-slate-300">
                                        <span className="text-slate-500">Verified:</span>
                                        {analysis.verified === "1" && <span className="flex items-center gap-1 text-emerald-400"><CheckCircle2 className="w-3 h-3"/> Confirmed</span>}
                                        {analysis.verified === "2" && <span className="flex items-center gap-1 text-red-400"><X className="w-3 h-3"/> Denied</span>}
                                        {analysis.verified === "3" && <span className="flex items-center gap-1 text-yellow-400"><AlertCircle className="w-3 h-3"/> Unexpected End</span>}
                                        {analysis.verified === "0" && <span className="flex items-center gap-1 text-slate-400"><HelpCircle className="w-3 h-3"/> Unclear</span>}
                                    </div>
                                </div>
                            ) : (
                                <p className="text-sm text-slate-500">
                                    {fetchError ? (
                                        <span className="flex flex-col gap-2">
                                            <span className="text-emerald-400 animate-pulse">{fetchError}</span>
                                            {fetchError.includes("timeout") && (
                                                <button 
                                                    onClick={simulateAnalysis}
                                                    className="text-xs text-indigo-400 hover:text-indigo-300 underline"
                                                >
                                                    Simulate Report (Demo Mode)
                                                </button>
                                            )}
                                        </span>
                                    ) : "Waiting for report generation..."}
                                </p>
                            )}
                        </div>
                    </div>
                    
                    {mode === 'dinodial' && !analysis && (
                        <button 
                            onClick={() => fetchAnalysis()}
                            disabled={isFetchingAnalysis || !callId}
                            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isFetchingAnalysis ? <Loader2 className="w-4 h-4 animate-spin"/> : <Search className="w-4 h-4"/>}
                            {fetchError?.includes("Retry") ? "Retry Report" : "Check Report"}
                        </button>
                    )}
                </div>

                {analysis && (
                    <div className="border-t border-slate-700 pt-4 mt-2">
                        <h4 className="text-sm font-bold text-slate-300 mb-3 flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 text-yellow-500" />
                            What could be better
                        </h4>
                        {analysis.issues && analysis.issues.length > 0 ? (
                            <ul className="space-y-2">
                                {analysis.issues.map((issue, idx) => (
                                    <li key={idx} className="text-sm text-slate-400 flex items-start gap-2 bg-slate-900/50 p-2 rounded">
                                        <span className="text-yellow-500 mt-0.5">•</span>
                                        {issue}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-sm text-emerald-400 flex items-center gap-2">
                                <Check className="w-4 h-4" /> No major issues detected. Great job!
                            </p>
                        )}
                    </div>
                )}
            </div>
        )}

        {feedbackTab === 'recording' && (
            <div className="flex flex-col items-center justify-center py-8">
                {recordingUrl ? (
                    <div className="w-full space-y-4">
                        <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                            <audio controls src={recordingUrl} className="w-full" />
                        </div>
                        <a href={recordingUrl} target="_blank" rel="noreferrer" className="text-xs text-indigo-400 hover:text-indigo-300 underline block text-center">
                            Download Audio File
                        </a>
                    </div>
                ) : (
                    <div className="text-center space-y-2">
                        <Volume2 className="w-12 h-12 text-slate-600 mx-auto" />
                        <p className="text-slate-400">Recording unavailable or processing...</p>
                        <button 
                            onClick={() => fetchAnalysis(true)} 
                            className="text-xs text-emerald-500 hover:text-emerald-400 underline"
                        >
                            Check again
                        </button>
                    </div>
                )}
            </div>
        )}
      </Card>

      <div className="flex justify-center pt-8">
        <button 
          onClick={resetApp}
          className="flex items-center gap-2 px-8 py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-full font-bold transition-all border border-slate-600 hover:border-slate-500"
        >
          <RotateCcw className="w-5 h-5" />
          New Session
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 p-6 font-sans selection:bg-emerald-500/30">
        {screen === 'landing' && renderLanding()}
        {screen === 'history' && renderHistory()}
        {screen === 'setup' && renderSetup()}
        {screen === 'calling' && renderCalling()}
        {screen === 'feedback' && renderFeedback()}
        
        {/* Footer */}
        <div className="fixed bottom-4 right-4 text-[10px] text-slate-700 font-mono">
            Gauntlet v4.1 • {mode === 'dinodial' ? 'Dinodial Telephony' : 'Browser Engine'}
        </div>
    </div>
  );
}
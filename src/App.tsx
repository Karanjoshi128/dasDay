import { useState } from "react";

type BriefingItem = {
  name: string;
  summary: string;
  why_it_matters: string;
  recent_news: string;
};

type BriefingResponse = {
  briefings: BriefingItem[];
};

export default function App() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<BriefingResponse | null>(null);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    setData(null);
    try {
      // Use the hosted Render backend for production
      const API_BASE = "https://dasday-server.onrender.com";
      const url = `${API_BASE}/api/generate`;
      console.log("[client] POST ->", url);
      const res = await fetch(url, { method: "POST" });
      const text = await res.text();
      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          "Server returned non-JSON response: " + text.slice(0, 200) + "..."
        );
      }
      if (!res.ok) {
        throw new Error(json?.error || "Failed to generate");
      }
      setData(json as BriefingResponse);
    } catch (e: any) {
      setError(e.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app">
      <div className="card">
        <h1 className="title">Market Matters Now</h1>
        <p className="subtitle">Gemini-powered tech briefing</p>
        <button
          className="glow-button"
          onClick={handleGenerate}
          disabled={loading}
        >
          {loading ? "Generating…" : "Generate"}
        </button>
        {error && <div className="error">{error}</div>}
        {data && (
          <div className="results">
            {data.briefings?.map((b, i) => (
              <div className="result-card" key={i}>
                <h3 className="company">{b.name}</h3>
                <p className="summary">{b.summary}</p>
                <p className="tag">Why it matters</p>
                <p className="why">{b.why_it_matters}</p>
                <p className="tag">Recent</p>
                <p className="news">{b.recent_news}</p>
              </div>
            ))}
          </div>
        )}
      </div>
      <footer className="footer">
        Theme: Neon Purple on Black • Gemini 1.5 Flash
      </footer>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import {
  FiAlertTriangle,
  FiArrowLeft,
  FiCheckCircle,
  FiExternalLink,
  FiFileText,
  FiFolder,
  FiLogOut,
  FiRefreshCw,
  FiSearch,
  FiSend,
  FiShield,
  FiXCircle,
} from 'react-icons/fi';
import { useLanguage } from '../../context/LanguageContext';
import {
  clearAccessToken,
  directGoogleDriveSignIn,
  googleRedirectSignIn,
  googleSignIn,
  initAuth,
  isEmbeddedFrame,
  logout,
} from '../../services/googleDriveAuth';
import './verificationVault.css';

const INSPECTABLE_MIME = (mimeType = '') =>
  mimeType === 'application/pdf' ||
  mimeType === 'application/vnd.google-apps.document' ||
  mimeType === 'text/plain' ||
  mimeType === 'text/csv' ||
  ['image/png', 'image/jpeg', 'image/webp'].includes(mimeType);

const formatBytes = (bytes) => {
  if (!bytes || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const GoogleSignInButton = ({ onClick, disabled }) => (
  <button
    type="button"
    className="gsi-material-button"
    onClick={onClick}
    disabled={disabled}
  >
    <div className="gsi-material-button-state" />
    <div className="gsi-material-button-content-wrapper">
      <div className="gsi-material-button-icon">
        <svg
          version="1.1"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 48 48"
          style={{ display: 'block' }}
        >
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
          />
          <path
            fill="#FBBC05"
            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
          />
          <path fill="none" d="M0 0h48v48H0z" />
        </svg>
      </div>
      <span className="gsi-material-button-contents">Sign in with Google</span>
    </div>
  </button>
);

const VerificationVault = ({ onBack }) => {
  const { lang, setLang, t } = useLanguage();

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [showOpenNewTab, setShowOpenNewTab] = useState(() => isEmbeddedFrame());
  const [showDirectFallback, setShowDirectFallback] = useState(false);

  const [driveMode, setDriveMode] = useState('verification');
  const [searchQuery, setSearchQuery] = useState('');
  const [files, setFiles] = useState([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  const [focusGoalIndex, setFocusGoalIndex] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [analysis, setAnalysis] = useState(null);

  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [advisorAnswer, setAdvisorAnswer] = useState('');

  const fetchDriveFiles = useCallback(
    async (accessToken, mode, query) => {
      if (!accessToken) return;
      setIsLoadingFiles(true);
      setFilesError('');
      try {
        const params = new URLSearchParams({ mode });
        if (query && query.trim()) {
          params.set('q', query.trim());
        }
        const res = await fetch(`/api/drive/files?${params.toString()}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const data = await res.json();
        if (res.status === 401) {
          clearAccessToken();
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice(t.vault.recheckAuth);
          return;
        }
        if (!res.ok) {
          throw new Error(data.error || 'Failed to read Google Drive.');
        }
        setFiles(Array.isArray(data.files) ? data.files : []);
      } catch (error) {
        setFilesError(error.message || 'Unable to connect to Google Drive.');
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [t.vault.recheckAuth]
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!needsAuth && token) {
      fetchDriveFiles(token, driveMode, searchQuery);
    }
  }, [needsAuth, token, driveMode, fetchDriveFiles, searchQuery]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice('');
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
        setShowDirectFallback(false);
      }
    } catch (error) {
      console.error('Google Sign-In error:', error);
      const code = error?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setAuthNotice(
          `${t.vault.authErrorUnauthorizedDomain} ${window.location.hostname}`
        );
      } else if (code === 'auth/popup-blocked') {
        setShowOpenNewTab(true);
        setShowDirectFallback(true);
        setAuthNotice(t.vault.authErrorPopupBlocked);
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setShowOpenNewTab(true);
        setShowDirectFallback(true);
        setAuthNotice(t.vault.authErrorPopupClosed);
      } else if (code === 'auth/operation-not-allowed') {
        setAuthNotice(t.vault.authErrorDisabled);
      } else if (code === 'auth/internal-error') {
        setShowOpenNewTab(true);
        setShowDirectFallback(true);
        setAuthNotice(t.vault.authErrorInternal);
      } else {
        setShowDirectFallback(true);
        setAuthNotice(`${t.vault.authError}${code ? ` (${code})` : ''}`);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleDirectConnect = async () => {
    setIsLoggingIn(true);
    setAuthNotice('');
    try {
      const result = await directGoogleDriveSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
        setShowDirectFallback(false);
      }
    } catch (error) {
      console.error('Direct Google Drive sign-in error:', error);
      const detail = error?.message || error?.code || '';
      setAuthNotice(
        detail ? `${t.vault.authError} (${detail})` : t.vault.authError
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRedirectConnect = async () => {
    setIsLoggingIn(true);
    setAuthNotice('');
    try {
      await googleRedirectSignIn();
    } catch (error) {
      console.error('Redirect sign-in error:', error);
      setAuthNotice(
        `${t.vault.authError}${error?.code ? ` (${error.code})` : ''}`
      );
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setToken(null);
    setFiles([]);
    setSelectedIds([]);
    setAnalysis(null);
    setAdvisorAnswer('');
    setNeedsAuth(true);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (token) {
      fetchDriveFiles(token, driveMode, searchQuery);
    }
  };

  const toggleSelectFile = (fileId) => {
    setSelectedIds((prev) => {
      if (prev.includes(fileId)) {
        return prev.filter((id) => id !== fileId);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), fileId];
      }
      return [...prev, fileId];
    });
  };

  const handleAnalyze = async () => {
    if (!token) return;
    setIsAnalyzing(true);
    setAnalysisError('');
    try {
      const res = await fetch('/api/verification/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          selectedFileIds: selectedIds,
          language: lang,
          focusGoal: t.vault.goals[focusGoalIndex] || t.vault.goals[0],
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        clearAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice(t.vault.recheckAuth);
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Analysis failed.');
      }
      setAnalysis(data.analysis || null);
    } catch (error) {
      setAnalysisError(error.message || 'Could not analyze Drive documents.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    if (!token || !question.trim()) return;
    setIsAsking(true);
    setAskError('');
    try {
      const res = await fetch('/api/verification/ask', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          question: question.trim(),
          language: lang,
          checklistSummary: analysis ? analysis.summary : '',
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        clearAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice(t.vault.recheckAuth);
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Failed to get instructions.');
      }
      setAdvisorAnswer(data.answer || '');
    } catch (error) {
      setAskError(error.message || 'Failed to contact advisor.');
    } finally {
      setIsAsking(false);
    }
  };

  const renderStatus = (status) => {
    if (status === 'ready') {
      return (
        <span className="vault__status vault__status--ready">
          <FiCheckCircle aria-hidden="true" />
          <span>{t.vault.statusLabels.ready}</span>
        </span>
      );
    }
    if (status === 'needs_attention') {
      return (
        <span className="vault__status vault__status--attention">
          <FiAlertTriangle aria-hidden="true" />
          <span>{t.vault.statusLabels.needs_attention}</span>
        </span>
      );
    }
    return (
      <span className="vault__status vault__status--missing">
        <FiXCircle aria-hidden="true" />
        <span>{t.vault.statusLabels.missing}</span>
      </span>
    );
  };

  return (
    <main id="verification-vault" className="vault-page" aria-label={t.vault.heading}>
      <div className="container">
        <div className="vault-page__topbar">
          {onBack ? (
            <button type="button" className="btn" onClick={onBack}>
              <FiArrowLeft aria-hidden="true" />
              <span>{t.vault.backToPortfolio}</span>
            </button>
          ) : (
            <span />
          )}

          <div className="lang-toggle" role="group" aria-label="Language switcher">
            <button
              type="button"
              className={`lang-toggle__btn ${lang === 'en' ? 'is-active' : ''}`}
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
            >
              EN
            </button>
            <button
              type="button"
              className={`lang-toggle__btn ${lang === 'bn' ? 'is-active' : ''}`}
              onClick={() => setLang('bn')}
              aria-pressed={lang === 'bn'}
            >
              বাংলা
            </button>
          </div>
        </div>

        <header className="vault-page__title">
          <h5>{t.vault.eyebrow}</h5>
          <h2>{t.vault.heading}</h2>
        </header>

        {isCheckingAuth ? (
          <div className="vault__card vault__gate">
            <p className="vault__gate-desc">{t.vault.checkingAuth}</p>
          </div>
        ) : needsAuth ? (
          <div className="vault__card vault__gate">
            <div className="vault__gate-icon" aria-hidden="true">
              <FiShield />
            </div>
            <h3>{t.vault.signedOutTitle}</h3>
            <p className="vault__gate-desc">{t.vault.signedOutDesc}</p>
            <p className="vault__gate-meta">{t.vault.signedOutScopeNote}</p>

            {authNotice && (
              <div className="vault__alert" role="alert">
                <span>{authNotice}</span>
              </div>
            )}

            <div className="vault__gate-action">
              <GoogleSignInButton onClick={handleLogin} disabled={isLoggingIn} />
              {showDirectFallback && (
                <button
                  type="button"
                  className="btn btn-primary vault__newtab-btn"
                  onClick={handleDirectConnect}
                  disabled={isLoggingIn}
                >
                  <span>{t.vault.directConnectBtn}</span>
                </button>
              )}
              {showDirectFallback && !isEmbeddedFrame() && (
                <button
                  type="button"
                  className="btn vault__newtab-btn"
                  onClick={handleRedirectConnect}
                  disabled={isLoggingIn}
                >
                  <span>{t.vault.redirectConnectBtn}</span>
                </button>
              )}
              {showOpenNewTab && (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/vault'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn vault__newtab-btn"
                >
                  <FiExternalLink aria-hidden="true" />
                  <span>{t.vault.openNewTab}</span>
                </a>
              )}
            </div>

            {showOpenNewTab && (
              <p className="vault__gate-tip">{t.vault.embeddedTip}</p>
            )}
          </div>
        ) : (
          <div className="vault__workspace">
            <div className="vault__card vault__header">
              <div className="vault__user">
                <span className="vault__user-name">{user?.displayName || user?.email}</span>
                <span className="vault__user-email">{user?.email}</span>
              </div>

              <div className="vault__header-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => fetchDriveFiles(token, driveMode, searchQuery)}
                  disabled={isLoadingFiles}
                >
                  <FiRefreshCw aria-hidden="true" />
                  <span>{t.vault.refresh}</span>
                </button>
                <button type="button" className="btn" onClick={handleSignOut}>
                  <FiLogOut aria-hidden="true" />
                  <span>{t.vault.signOut}</span>
                </button>
              </div>
            </div>

            <div className="vault__grid">
              {/* Left Column: Live Google Drive Browser */}
              <div className="vault__card vault__drive-panel">
                <div className="vault__controls-top">
                  <div className="vault__tabs" role="group" aria-label="Drive filter mode">
                    <button
                      type="button"
                      className={`vault__tab ${driveMode === 'verification' ? 'is-active' : ''}`}
                      onClick={() => setDriveMode('verification')}
                    >
                      {t.vault.filterVerification}
                    </button>
                    <button
                      type="button"
                      className={`vault__tab ${driveMode === 'all' ? 'is-active' : ''}`}
                      onClick={() => setDriveMode('all')}
                    >
                      {t.vault.filterAll}
                    </button>
                  </div>

                  <p className="vault__select-hint">
                    {t.vault.selectHint} ({selectedIds.length}/3 {t.vault.selectedCount})
                  </p>
                </div>

                <form className="vault__search" onSubmit={handleSearchSubmit}>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.vault.searchPlaceholder}
                    aria-label={t.vault.searchPlaceholder}
                  />
                  <button type="submit" className="btn">
                    <FiSearch aria-hidden="true" />
                    <span>{t.vault.searchBtn}</span>
                  </button>
                </form>

                {filesError && (
                  <div className="vault__alert" role="alert">
                    <span>{filesError}</span>
                    <button type="button" className="vault__retry-link" onClick={handleLogin}>
                      {t.vault.reconnect}
                    </button>
                  </div>
                )}

                {isLoadingFiles ? (
                  <div className="vault__skeletons" aria-label={t.vault.loadingFiles}>
                    <div className="vault__skeleton" />
                    <div className="vault__skeleton" />
                    <div className="vault__skeleton" />
                    <div className="vault__skeleton" />
                  </div>
                ) : files.length === 0 ? (
                  <div className="vault__empty">
                    <FiFolder aria-hidden="true" />
                    <p>{t.vault.emptyFiles}</p>
                  </div>
                ) : (
                  <ul className="vault__file-list">
                    {files.map((file) => {
                      const canInspect = INSPECTABLE_MIME(file.mimeType);
                      const isSelected = selectedIds.includes(file.id);
                      return (
                        <li
                          key={file.id}
                          className={`vault__file-row ${isSelected ? 'is-selected' : ''}`}
                        >
                          <label className="vault__file-main">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={!canInspect}
                              onChange={() => toggleSelectFile(file.id)}
                              aria-label={file.name}
                            />
                            <FiFileText className="vault__file-icon" aria-hidden="true" />
                            <div className="vault__file-info">
                              <span className="vault__file-name">{file.name}</span>
                              <span className="vault__file-meta">
                                {t.vault.categories[file.category] || t.vault.categories.general}
                                {file.size ? ` · ${formatBytes(file.size)}` : ''}
                              </span>
                            </div>
                          </label>

                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="vault__open-link"
                            >
                              <span>{t.vault.openFile}</span>
                              <FiExternalLink aria-hidden="true" />
                            </a>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Right Column: Verification Analyzer & Step-by-Step Guide */}
              <div className="vault__card vault__guide-panel">
                <div className="vault__goal-block">
                  <span className="vault__label">{t.vault.goalLabel}</span>
                  <div className="vault__tabs">
                    {t.vault.goals.map((goal, idx) => (
                      <button
                        key={goal}
                        type="button"
                        className={`vault__tab ${focusGoalIndex === idx ? 'is-active' : ''}`}
                        onClick={() => setFocusGoalIndex(idx)}
                      >
                        {goal}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary vault__analyze-btn"
                  onClick={handleAnalyze}
                  disabled={isAnalyzing}
                >
                  {isAnalyzing ? t.vault.analyzingBtn : t.vault.analyzeBtn}
                </button>

                {analysisError && (
                  <div className="vault__alert" role="alert">
                    {analysisError}
                  </div>
                )}

                {analysis && (
                  <div className="vault__results">
                    <div className="vault__result-block">
                      <h4>{t.vault.summaryHeading}</h4>
                      <p>{analysis.summary}</p>
                    </div>

                    {Array.isArray(analysis.checklist) && analysis.checklist.length > 0 && (
                      <div className="vault__result-block">
                        <h4>{t.vault.checklistHeading}</h4>
                        <div className="vault__checklist">
                          {analysis.checklist.map((entry) => (
                            <article className="vault__check-item" key={`${entry.category}-${entry.item}`}>
                              <div className="vault__check-head">
                                <div>
                                  <span className="vault__check-cat">{entry.category}</span>
                                  <h5>{entry.item}</h5>
                                </div>
                                {renderStatus(entry.status)}
                              </div>
                              <p className="vault__check-files">
                                <strong>{t.vault.matchedLabel}</strong>{' '}
                                {entry.matchedFiles && entry.matchedFiles.length > 0
                                  ? entry.matchedFiles.join(', ')
                                  : t.vault.noMatchLabel}
                              </p>
                              <p className="vault__check-guidance">{entry.guidance}</p>
                            </article>
                          ))}
                        </div>
                      </div>
                    )}

                    {Array.isArray(analysis.stepByStepInstructions) &&
                      analysis.stepByStepInstructions.length > 0 && (
                        <div className="vault__result-block">
                          <h4>{t.vault.stepsHeading}</h4>
                          <ol className="vault__steps">
                            {analysis.stepByStepInstructions.map((step, idx) => (
                              <li key={step.stepTitle}>
                                <strong>
                                  {String(idx + 1).padStart(2, '0')}. {step.stepTitle}
                                </strong>
                                <p>{step.action}</p>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}

                    {Array.isArray(analysis.recommendedFolderStructure) &&
                      analysis.recommendedFolderStructure.length > 0 && (
                        <div className="vault__result-block">
                          <h4>{t.vault.foldersHeading}</h4>
                          <ul className="vault__folders">
                            {analysis.recommendedFolderStructure.map((folderLine) => (
                              <li key={folderLine}>{folderLine}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                )}

                <form className="vault__ask-form" onSubmit={handleAsk}>
                  <label htmlFor="vault-ask-input" className="vault__label">
                    {t.vault.askHeading}
                  </label>
                  <div className="vault__ask-row">
                    <input
                      id="vault-ask-input"
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder={t.vault.askPlaceholder}
                    />
                    <button type="submit" className="btn btn-primary" disabled={isAsking}>
                      <FiSend aria-hidden="true" />
                      <span>{isAsking ? t.vault.askingBtn : t.vault.askBtn}</span>
                    </button>
                  </div>
                  {askError && (
                    <div className="vault__alert" role="alert">
                      {askError}
                    </div>
                  )}
                  {advisorAnswer && (
                    <div className="vault__answer">
                      <p>{advisorAnswer}</p>
                    </div>
                  )}
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};

export default VerificationVault;

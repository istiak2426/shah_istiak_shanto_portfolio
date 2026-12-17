import React, { useEffect, useState } from 'react';
import { LanguageProvider } from './context/LanguageContext';
import Navbar from './components/navbar/Navbar';
import Header from './components/header/Header';
import RecruiterBrief from './components/recruiter/RecruiterBrief';
import Portfolio from './components/portfolio/Portfolio';
import Career from './components/career/Career';
import Experience from './components/experience/Experience';
import Testimonials from './components/testimonials/Testimonials';
import About from './components/about/About';
import VerificationVault from './components/vault/VerificationVault';
import Contact from './components/contact/Contact';
import Footer from './components/footer/Footer';

const checkIsVaultRoute = () => {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname === '/vault' ||
    window.location.pathname === '/vault/' ||
    window.location.hash === '#vault'
  );
};

const App = () => {
  const [isVaultView, setIsVaultView] = useState(checkIsVaultRoute);

  useEffect(() => {
    const syncRoute = () => setIsVaultView(checkIsVaultRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const handleBackToPortfolio = () => {
    window.history.pushState({}, '', '/');
    setIsVaultView(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <LanguageProvider>
      {isVaultView ? (
        <VerificationVault onBack={handleBackToPortfolio} />
      ) : (
        <>
          <Navbar />
          <Header />
          <RecruiterBrief />
          <Portfolio />
          <Career />
          <Experience />
          <Testimonials />
          <About />
          <Contact />
          <Footer />
        </>
      )}
    </LanguageProvider>
  );
};

export default App;

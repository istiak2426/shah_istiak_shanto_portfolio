import React from "react";
import { useLanguage } from "../../context/LanguageContext";

const CV_PATH = "/assets/aistudio/Shah_Istiak_Shanto_7ca50946.pdf";

const CTA = () => {
  const { t } = useLanguage();

  return (
    <div className="cta">
      <a href="#portfolio" className="btn btn-primary">
        {t.hero.ctaProjects}
      </a>
      <a
        href={CV_PATH}
        download="Shah_Istiak_Shanto_Resume.pdf"
        className="btn"
      >
        {t.hero.ctaCv}
      </a>
      <a href="#contact" className="btn">
        {t.hero.ctaTalk}
      </a>
    </div>
  );
};

export default CTA;

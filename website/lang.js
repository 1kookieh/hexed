/** Only on the English page, before it is drawn: opens the page in the language of the browser, or in the one chosen before. */
{
  const pages = ["pt", "es-419", "es", "fr", "de", "pl", "tr", "ru", "zh-cn", "ko", "ja"];
  const pageFor = (tag) => {
    const code = tag.toLowerCase();
    const [base] = code.split("-");
    if (base === "en") return "en";
    if (base === "es") return code === "es" || code === "es-es" ? "es" : "es-419";
    return pages.find((page) => page.split("-")[0] === base);
  };
  let chosen = null;
  try {
    chosen = localStorage.getItem("language");
  } catch {
    // The browser does not keep anything: the language of the browser decides.
  }
  const page = chosen ?? navigator.languages.map(pageFor).find(Boolean);
  if (pages.includes(page)) location.replace(`/${page}/${location.hash}`);
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
}

const lineBreak = '\\'.repeat(3);

function safeLink(value) {
  if (!value || /[\u0000-\u0020\u007f\\]/.test(value)) return '';
  if (/^\/(?!\/)/.test(value) || /^#[^#]/.test(value)) return value;
  if (!/^(?:https?:\/\/|mailto:)/i.test(value)) return '';
  try {
    const url = new URL(value);
    return ['https:','http:','mailto:'].includes(url.protocol) && !url.username && !url.password ? value : '';
  } catch { return ''; }
}

function readLink(source, start) {
  let labelEnd = start + 1;
  for (; labelEnd < source.length; labelEnd++) {
    if (source[labelEnd] === '\\') { labelEnd++; continue; }
    if (source[labelEnd] === '[') return null;
    if (source[labelEnd] === ']') break;
  }
  if (labelEnd >= source.length || source[labelEnd + 1] !== '(') return null;
  let end = labelEnd + 2, depth = 1;
  for (; end < source.length; end++) {
    if (source[end] === '(') depth++;
    else if (source[end] === ')' && --depth === 0) break;
  }
  if (depth) return null;
  const href = safeLink(source.slice(labelEnd + 2, end));
  return href ? {label:source.slice(start + 1, labelEnd), href, end:end + 1} : null;
}

function inlineMarkdown(value, depth = 0, allowLinks = true) {
  const source = String(value);
  if (depth > 12) return escapeHtml(source).split(lineBreak).join('<br>');
  const output = [];
  for (let index = 0; index < source.length;) {
    if (source.startsWith(lineBreak, index)) {
      output.push('<br>'); index += lineBreak.length; continue;
    }
    if (source[index] === '\\' && /[\\`*_[\]()]/.test(source[index + 1] || '')) {
      output.push(escapeHtml(source[index + 1])); index += 2; continue;
    }
    if (source[index] === '`') {
      const end = source.indexOf('`', index + 1);
      if (end > index + 1) {
        output.push(`<code>${escapeHtml(source.slice(index + 1, end))}</code>`);
        index = end + 1; continue;
      }
    }
    if (allowLinks && source[index] === '[') {
      const link = readLink(source, index);
      if (link) {
        output.push(`<a href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer">${inlineMarkdown(link.label, depth + 1, false)}</a>`);
        index = link.end; continue;
      }
    }
    let emphasis = false;
    for (const delimiter of ['***','___','**','__','*','_']) {
      if (!source.startsWith(delimiter, index)) continue;
      if (delimiter[0] === '_' && /[\p{L}\p{N}]/u.test(source[index - 1] || '')) continue;
      const end = source.indexOf(delimiter, index + delimiter.length);
      const inner = end < 0 ? '' : source.slice(index + delimiter.length, end);
      if (!inner || /^\s|\s$/.test(inner)) continue;
      if (delimiter[0] === '_' && /[\p{L}\p{N}]/u.test(source[end + delimiter.length] || '')) continue;
      const formatted = inlineMarkdown(inner, depth + 1, allowLinks);
      output.push(delimiter.length === 3 ? `<strong><em>${formatted}</em></strong>` : delimiter.length === 2 ? `<strong>${formatted}</strong>` : `<em>${formatted}</em>`);
      index = end + delimiter.length; emphasis = true; break;
    }
    if (emphasis) continue;
    output.push(escapeHtml(source[index])); index++;
  }
  return output.join('');
}

const headingPattern = /^ {0,3}(#{1,6})[\t ]+(.*)$/;
const numberedHeadingPattern = /^ {0,3}\*\*(\d{1,2}[.)])[\t ]*([^\s*][^*]*?)\*\*[\t ]*$/;
const listPattern = /^ {0,3}([-+*]|\d{1,9}[.)])[\t ]+(.*)$/;
const quotePattern = /^ {0,3}>[\t ]?(.*)$/;
function startsBlock(line) {
  return !line.trim() || headingPattern.test(line) || numberedHeadingPattern.test(line) || listPattern.test(line) || quotePattern.test(line);
}

// This intentionally small Markdown subset never passes source HTML to the page.
export function renderMarkdown(value = '', depth = 0) {
  const lines = String(value).replace(/\r\n?/g, '\n').split('\n');
  if (depth > 8) return `<p>${inlineMarkdown(lines.join(' '))}</p>`;
  const output = [];
  for (let index = 0; index < lines.length;) {
    if (!lines[index].trim()) { index++; continue; }
    const heading = lines[index].match(headingPattern);
    if (heading) {
      // Article titles are h2; Markdown headings follow that document hierarchy.
      const level = Math.min(6, heading[1].length + 2);
      output.push(`<h${level}>${inlineMarkdown(heading[2].replace(/[\t ]+#+[\t ]*$/, ''))}</h${level}>`);
      index++; continue;
    }
    const numberedHeading = lines[index].match(numberedHeadingPattern);
    if (numberedHeading) {
      output.push(`<h3>${inlineMarkdown(numberedHeading[1]+' '+numberedHeading[2].trim())}</h3>`);
      index++; continue;
    }
    if (quotePattern.test(lines[index])) {
      const quote = [];
      while (index < lines.length && quotePattern.test(lines[index])) quote.push(lines[index++].match(quotePattern)[1]);
      output.push(`<blockquote>${renderMarkdown(quote.join('\n'), depth + 1)}</blockquote>`);
      continue;
    }
    const firstItem = lines[index].match(listPattern);
    if (firstItem) {
      const ordered = /^\d/.test(firstItem[1]);
      const items = [];
      while (index < lines.length) {
        const item = lines[index].match(listPattern);
        if (!item || /^\d/.test(item[1]) !== ordered) break;
        const parts = [item[2]]; index++;
        while (index < lines.length && /^[\t ]{2,}\S/.test(lines[index]) && !startsBlock(lines[index])) parts.push(lines[index++].trim());
        items.push(`<li>${inlineMarkdown(parts.join(' '))}</li>`);
      }
      const tag = ordered ? 'ol' : 'ul';
      const start = ordered && parseInt(firstItem[1], 10) !== 1 ? ` start="${parseInt(firstItem[1], 10)}"` : '';
      output.push(`<${tag}${start}>${items.join('')}</${tag}>`);
      continue;
    }
    const paragraph = [lines[index++]];
    while (index < lines.length && !startsBlock(lines[index])) paragraph.push(lines[index++]);
    output.push(`<p>${inlineMarkdown(paragraph.join(' '))}</p>`);
  }
  return output.join('');
}

export function renderArticle(raw, {classes = 'content-block block-article', titleStyle = '', heading = '', key = ''} = {}) {
  const english = Boolean(String(raw.title || '').trim() || String(raw.body || '').trim());
  const chinese = Boolean(String(raw.titleZh || '').trim() || String(raw.bodyZh || '').trim());
  const defaultLanguage = english || !chinese ? 'en' : 'zh';
  const languages = english && chinese ? ['en','zh'] : [defaultLanguage];
  const switcher = languages.length > 1 ? '<div class="article-language-switch" role="group" aria-label="Article language"><button type="button" data-article-language="en" lang="en" aria-pressed="true">English</button><button type="button" data-article-language="zh" lang="zh-Hans" aria-pressed="false">中文</button></div>' : '';
  const titleValues = {en:String(raw.title || '').trim(),zh:String(raw.titleZh || '').trim()};
  const titleLanguages = ['en','zh'].filter(language => titleValues[language]);
  if (!titleLanguages.length) {
    titleLanguages.push(defaultLanguage);
    titleValues[defaultLanguage] = defaultLanguage === 'zh' ? '未命名文章' : 'Untitled article';
  }
  const titles = titleLanguages.map((language,index) => {
    return `<span class="article-title-${index ? 'secondary' : 'primary'}" data-article-summary="${language}" lang="${language === 'zh' ? 'zh-Hans' : 'en'}">${escapeHtml(titleValues[language]).split(lineBreak).join('<br>')}</span>`;
  }).join('');
  const versions = languages.map(language => {
    const body = language === 'zh' ? raw.bodyZh : raw.body;
    return `<section class="article-version" data-article-version="${language}" lang="${language === 'zh' ? 'zh-Hans' : 'en'}" aria-label="${language === 'zh' ? '中文文章' : 'English article'}"${language !== defaultLanguage ? ' hidden' : ''}><div class="article-body">${renderMarkdown(body || '')}</div></section>`;
  }).join('');
  return `<article class="${escapeHtml(classes)}" data-article-key="${escapeHtml(key || raw.id || '')}" data-article-default="${defaultLanguage}"${titleStyle ? ` style="${escapeHtml(titleStyle)}"` : ''}><div class="block-content">${heading}${switcher}<details class="article-reader" data-article-reader><summary class="article-summary"><h2 class="article-title">${titles}</h2><span class="article-disclosure" aria-hidden="true"></span></summary><div class="article-reading">${versions}</div></details></div></article>`;
}

const installations = new WeakMap();
export function installArticleLanguages(root = globalThis.document) {
  if (!root?.querySelectorAll || !root?.addEventListener) return;
  let memory = installations.get(root);
  function setLanguage(article, language) {
    if (![...article.querySelectorAll('[data-article-version]')].some(panel => panel.dataset.articleVersion === language)) return;
    for (const panel of article.querySelectorAll('[data-article-version]')) panel.hidden = panel.dataset.articleVersion !== language;
    for (const button of article.querySelectorAll('[data-article-language]')) button.setAttribute('aria-pressed', String(button.dataset.articleLanguage === language));
  }
  if (!memory) {
    memory = {languages:new Map(),expanded:new Map()};
    installations.set(root, memory);
    root.addEventListener('click', event => {
      if (event.defaultPrevented) return;
      const button = event.target.closest?.('button[data-article-language]');
      const article = button?.closest('[data-article-key]');
      if (article && root.contains(article)) {
        memory.languages.set(article.dataset.articleKey, button.dataset.articleLanguage);
        setLanguage(article, button.dataset.articleLanguage);
        return;
      }
      const summary = event.target.closest?.('summary.article-summary');
      const reader = summary?.closest('[data-article-reader]');
      const container = reader?.closest('[data-article-key]');
      if (container && root.contains(container)) {
        // Remember the native click before a rapid preview update can replace it.
        memory.expanded.set(container.dataset.articleKey, !reader.open);
      }
    });
    root.addEventListener('toggle', event => {
      const reader = event.target;
      if (!reader.matches?.('[data-article-reader]')) return;
      const article = reader.closest('[data-article-key]');
      if (article && root.contains(article)) memory.expanded.set(article.dataset.articleKey, reader.open);
    }, true);
  }
  for (const article of root.querySelectorAll('[data-article-key]')) {
    setLanguage(article, memory.languages.get(article.dataset.articleKey) || article.dataset.articleDefault);
    const reader = article.querySelector('[data-article-reader]');
    if (reader && memory.expanded.has(article.dataset.articleKey)) {
      reader.open = memory.expanded.get(article.dataset.articleKey);
    }
  }
}

if (typeof document !== 'undefined') installArticleLanguages();

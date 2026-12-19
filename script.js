const MOVE_THRESHOLD = 15;
const PRESS_DURATION = 500;
const BOOK_CACHE_LIMIT = 50;
const bookCache = new Map();
const activeBadges = new Set();
const badgeFits = new Set();
let badgeFrame = 0;
let review = null;

function getCachedBook(key) {
    const cached = bookCache.get(key);
    if (cached) {
        bookCache.delete(key);
        bookCache.set(key, cached);
    }
    return cached;
}

function setCachedBook(key, promise) {
    bookCache.set(key, promise);
    while (bookCache.size > BOOK_CACHE_LIMIT) {
        const oldest = bookCache.keys().next().value;
        bookCache.delete(oldest);
    }
}

let globalConfig = {};
let currentUserId = null;

let editor = null;

let uiInitialized = false;
let inputTabButtons = null;
let inputTabContents = null;

const BADGE_OPTIONS = {
    baseFontSize: 14,

    comment: {
        maxHeight: 21,
        maxWidth: 142.5
    },

    reply: {
        maxHeight: 16.5,
        maxWidth: 112.5
    }
};

const BADGE_LAYOUT_CSS = `
    :host {
        display: inline-block;
        position: relative;
        flex: 0 0 auto;
        vertical-align: middle;
        line-height: 0;
    }

    .viewport {
        position: relative;
        display: block;
        width: 0;
        height: 0;
        overflow: visible;
    }

    .scaler {
        position: absolute;
        top: 0;
        left: 0;
        display: block;
        width: max-content;
        transform-origin: left top;
        line-height: normal;
    }

    .source {
        display: flow-root;
        width: max-content;
    }
`;

const BADGE_BASE_CSS = `
    :host {
        font-family:
            -apple-system,
            BlinkMacSystemFont,
            "Segoe UI",
            Roboto,
            sans-serif;
        font-size: ${BADGE_OPTIONS.baseFontSize}px;
        line-height: 1.4;
        color: #fff;
    }

    .badge {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        padding: 3px 10px;
        border-radius: 9999px;
        background: #94a3b8;
        color: #fff;
        font-size: inherit;
        font-weight: 600;
        line-height: 1.4;
        white-space: nowrap;
        vertical-align: middle;
    }

    .badge__text {
        position: relative;
        z-index: 1;
    }

    .badge-image {
        display: block;
        width: auto;
        height: auto;
        max-width: none;
        border: 0;
    }
`;

const ICONS = {
    helpful: {
        outline: `
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-linecap="round"
                 stroke-linejoin="round">
                <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path>
            </svg>
        `,
        filled: `
            <svg viewBox="0 0 24 24"
                 fill="currentColor"
                 stroke="currentColor"
                 stroke-linecap="round"
                 stroke-linejoin="round">
                <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path>
            </svg>
        `
    },

    not_helpful: {
        outline: `
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-linecap="round"
                 stroke-linejoin="round">
                <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zM17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"></path>
            </svg>
        `,
        filled: `
            <svg viewBox="0 0 24 24"
                 fill="currentColor"
                 stroke="currentColor"
                 stroke-linecap="round"
                 stroke-linejoin="round">
                <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zM17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"></path>
            </svg>
        `
    }
};

const ui = {};

function getUIElement(id) {
    if (!ui[id]) {
        ui[id] = document.getElementById(id);
    }
    return ui[id];
}

const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
};

function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => HTML_ESCAPES[char]);
}

function formatNumber(value) {
    const number = Number(value) || 0;

    return number >= 1e4
        ? (number / 1e4).toFixed(1) + '万'
        : number.toLocaleString();
}

let nextControlId = 0;
function makeId(prefix) {
    return `comment-ui-${prefix}-${++nextControlId}`;
}

function safeImageUrl(value, baseUrl = globalConfig.baseUrl) {
    if (!value) return '';

    try {
        const base = baseUrl
            ? String(baseUrl).replace(/\/+$/, '') + '/'
            : document.baseURI;

        const url = new URL(String(value), base);

        if (url.protocol === 'https:' || url.protocol === 'http:') {
            return url.href;
        }
    } catch {
    }

    return '';
}

function createAuthHeaders(userToken) {
    const headers = {};

    if (userToken) {
        headers.Authorization = userToken;
    }

    return headers;
}

function parseUserToken(userToken) {
    if (!userToken) return null;

    try {
        const token = String(userToken)
            .trim()
            .replace(/^Bearer\s+/i, '');

        const parts = token.split('.');
        if (parts.length < 2) return null;

        let payload = parts[1]
            .replace(/-/g, '+')
            .replace(/_/g, '/');

        payload = payload.padEnd(
            Math.ceil(payload.length / 4) * 4,
            '='
        );

        const binary = atob(payload);
        const bytes = Uint8Array.from(
            binary,
            char => char.charCodeAt(0)
        );

        const data = JSON.parse(
            new TextDecoder().decode(bytes)
        );

        return data.sub == null ? null : String(data.sub);
    } catch (error) {
        console.error('解析 token 失败:', error);
        return null;
    }
}

async function requestJSON(url, options = {}) {
    const response = await fetch(url, options);

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error(`服务器返回格式错误（HTTP ${response.status}）`);
    }

    if (!response.ok) {
        throw new Error(
            result?.message ||
            result?.error ||
            `请求失败（HTTP ${response.status}）`
        );
    }

    return result;
}

function showToast(message, type = 'info', duration = 3000) {
    const container = getUIElement('toastContainer');
    if (!container) {
        alert(message);
        return;
    }
    const safeType = ['success', 'error', 'info'].includes(type) ? type : 'info';
    const toast = document.createElement('div');
    toast.className = `toast-message ${safeType}`;
    toast.setAttribute('role', safeType === 'error' ? 'alert' : 'status');
    toast.setAttribute('aria-atomic', 'true');

    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = safeType === 'success' ? '✓' : safeType === 'error' ? '!' : 'i';
    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = String(message);
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'toast-close';
    dismiss.setAttribute('aria-label', '关闭提示');
    dismiss.textContent = '×';
    toast.append(icon, text, dismiss);
    container.appendChild(toast);

    let closed = false;
    let timer;
    const close = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        toast.classList.remove('show');
        toast.classList.add('hide');
        setTimeout(() => toast.remove(), 280);
    };
    requestAnimationFrame(() => {
        if (!closed) toast.classList.add('show');
    });
    const milliseconds = Number(duration);
    timer = setTimeout(close, Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 3000);
    toast.addEventListener('click', close);
}

function scheduleAllBadges() {
    activeBadges.forEach(badge => badge.scheduleFit());
}

const badgeBySource = new WeakMap();
const badgeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(entries => {
        for (const { target } of entries) badgeBySource.get(target)?.scheduleFit();
    })
    : null;

window.addEventListener('resize', scheduleAllBadges, { passive: true });
document.fonts?.ready.then(scheduleAllBadges);
document.fonts?.addEventListener?.('loadingdone', scheduleAllBadges);

class SourceBadge extends HTMLElement {
    constructor() {
        super();

        this.attachShadow({ mode: 'open' });

        this._scheduleBound = () => this.scheduleFit();
    }

    connectedCallback() {
        if (!this._source) this.build();
        activeBadges.add(this);
        badgeBySource.set(this._source, this);
        badgeObserver?.observe(this._source);
        this.scheduleFit();
    }

    disconnectedCallback() {
        activeBadges.delete(this);
        badgeFits.delete(this);
        badgeObserver?.unobserve(this._source);
    }

    build() {
        let badge = {};

        try {
            badge = JSON.parse(
                this.getAttribute('data-badge') || '{}'
            );
        } catch {
        }

        const name = String(badge.name || '');

        this.title = String(
            badge.description || badge.name || ''
        );

        this.setAttribute('aria-label', name);

        const layoutStyle = document.createElement('style');
        layoutStyle.textContent = BADGE_LAYOUT_CSS;

        this._viewport = document.createElement('div');
        this._viewport.className = 'viewport';

        this._scaler = document.createElement('div');
        this._scaler.className = 'scaler';

        this._source = document.createElement('span');
        this._source.className = 'source';

        this._sourceRoot = this._source.attachShadow({
            mode: 'open'
        });

        const customCSS = typeof badge.badge_css === 'string'
            ? badge.badge_css
            : '';

        const sourceStyle = document.createElement('style');
        sourceStyle.textContent = customCSS
            ? `${BADGE_BASE_CSS}\n${customCSS}`
            : BADGE_BASE_CSS;

        this._sourceRoot.append(sourceStyle);

        const customHTML = typeof badge.badge_html === 'string'
            ? badge.badge_html.trim()
            : '';

        const imageUrl = safeImageUrl(
            badge.image_url,
            badge.base_url
        );

        if (customHTML && window.DOMPurify) {
            const fragment = DOMPurify.sanitize(customHTML, {
                RETURN_DOM_FRAGMENT: true,

                USE_PROFILES: {
                    html: true,
                    svg: true,
                    svgFilters: true
                },

                FORBID_TAGS: [
                    'script',
                    'style',
                    'iframe',
                    'object',
                    'embed',
                    'link',
                    'meta',
                    'base'
                ]
            });

            if (fragment.childNodes.length > 0) {
                this._sourceRoot.appendChild(fragment);
            } else {
                this.appendDefaultBadge(name);
            }
        } else if (
            !customHTML &&
            !customCSS.trim() &&
            imageUrl
        ) {
            const image = document.createElement('img');
            image.className = 'badge-image';
            image.src = imageUrl;
            image.alt = name;
            image.decoding = 'async';

            this._sourceRoot.appendChild(image);
        } else {
            this.appendDefaultBadge(name);
        }

        this._sourceRoot.querySelectorAll('img').forEach(image => {
            image.addEventListener(
                'load',
                this._scheduleBound
            );

            image.addEventListener(
                'error',
                this._scheduleBound
            );
        });

        this._scaler.appendChild(this._source);
        this._viewport.appendChild(this._scaler);

        this.shadowRoot.append(
            layoutStyle,
            this._viewport
        );
    }

    appendDefaultBadge(name) {
        const badge = document.createElement('span');
        badge.className = 'badge';

        const text = document.createElement('span');
        text.className = 'badge__text';
        text.textContent = name;

        badge.appendChild(text);
        this._sourceRoot.appendChild(badge);
    }

    scheduleFit() {
        if (!this.isConnected) return;
        badgeFits.add(this);
        if (badgeFrame) return;
        badgeFrame = requestAnimationFrame(() => {
            badgeFrame = 0;
            const styleCache = new WeakMap();
            const fits = Array.from(badgeFits, badge => badge.measure(styleCache)).filter(Boolean);
            badgeFits.clear();
            for (const fit of fits) fit();
        });
    }

    measure(styleCache) {
        if (!this._source) return;
        const width = Math.max(
            this._source.offsetWidth,
            this._source.scrollWidth
        );

        const height = Math.max(
            this._source.offsetHeight,
            this._source.scrollHeight
        );

        if (!width || !height) {
            return;
        }

        const options = this.getAttribute('size') === 'reply'
            ? BADGE_OPTIONS.reply
            : BADGE_OPTIONS.comment;

        let availableWidth = options.maxWidth;
        const parent = this.parentElement;

        if (parent && parent.clientWidth > 0) {
            let style = styleCache?.get(parent);
            if (!style) {
                style = getComputedStyle(parent);
                styleCache?.set(parent, style);
            }

            availableWidth = parent.clientWidth
                - (parseFloat(style.paddingLeft) || 0)
                - (parseFloat(style.paddingRight) || 0);
        }

        const maxWidth = Math.max(
            1,
            Math.min(options.maxWidth, availableWidth)
        );

        const scale = Math.min(
            1,
            options.maxHeight / height,
            maxWidth / width
        );

        const displayWidth = `${width * scale}px`;
        const displayHeight = `${height * scale}px`;

        return () => {
            this._scaler.style.transform = `scale(${scale})`;
            this._viewport.style.width = displayWidth;
            this._viewport.style.height = displayHeight;
        };
    }
}

if (!customElements.get('source-badge')) {
    customElements.define('source-badge', SourceBadge);
}

function renderSourceBadge(badge, isReply) {
    const data = {
        name: badge.name || '',
        description: badge.description || '',
        image_url: badge.image_url || '',
        badge_html: badge.badge_html || '',
        badge_css: badge.badge_css || '',
        base_url: globalConfig.baseUrl || ''
    };

    return `
        <source-badge
            size="${isReply ? 'reply' : 'comment'}"
            data-badge="${escapeHTML(JSON.stringify(data))}"
        ></source-badge>
    `;
}

const BLOCK_ICON = `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <circle cx="12" cy="9" r="2.2" fill="currentColor"/>
        <path d="M7.8 17.2c.8-2.1 2.2-3.1 4.2-3.1s3.4 1 4.2 3.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M5.2 5.2 18.8 18.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
`;

async function blockUser(userId, authorName, button) {
    if (button.disabled) return;
    if (!globalConfig.userToken) {
        showToast('请先登录', 'error');
        return;
    }
    if (!confirm(
        '确定要屏蔽「' + authorName +
        '」吗？\n\n屏蔽后将无法看到其后续发言。'
    )) return;

    const config = globalConfig;
    button.disabled = true;
    try {
        const response = await fetch(
            `${config.baseUrl}/api/v2/users/${encodeURIComponent(userId)}/block`,
            { method: 'POST', headers: createAuthHeaders(config.userToken) }
        );
        if (!response.ok) throw new Error(`请求失败（HTTP ${response.status}）`);
        if (config !== globalConfig) return;
        showToast('屏蔽成功', 'success');
        await refreshReview();
    } catch (error) {
        if (config === globalConfig) showToast('屏蔽失败: ' + error.message, 'error');
    } finally {
        button.disabled = false;
    }
}

async function loadBookCard(
    bookId,
    element,
    baseUrl,
    showTags,
    showBio,
    userToken
) {
    element.innerHTML =
        '<div class="book-loading">加载书籍信息...</div>';

    const cacheKey = bookId;

    try {
        let promise = getCachedBook(cacheKey);
        if (!promise) {
            promise = requestJSON(`${baseUrl}/api/novels/${encodeURIComponent(bookId)}/detail`, {
                headers: createAuthHeaders(userToken)
            }).then(result => {
                if (!result.success || !result.id) throw new Error('数据错误');
                return result;
            });
            setCachedBook(cacheKey, promise);
            promise.catch(() => {
                if (bookCache.get(cacheKey) === promise) bookCache.delete(cacheKey);
            });
        }
        const data = await promise;
        if (!element.isConnected) return;

        renderBookCard(
            element,
            data,
            showTags,
            showBio,
            baseUrl,
            bookId
        );
    } catch {
        if (!element.isConnected) return;

        element.innerHTML = `
            <div class="book-error">
                加载书籍信息失败
                <div style="font-size:11px;margin-top:4px">
                    ID: ${escapeHTML(bookId)}
                </div>
            </div>
        `;
    }
}

function renderBookCard(
    element,
    bookData,
    showTags,
    showBio,
    baseUrl,
    bookId
) {
    const title = String(bookData.title || '未知书籍');
    const authorName = String(bookData.authorName || '未知');
    const description = String(bookData.description || '');

    const tags = Array.isArray(bookData.tags)
        ? bookData.tags
        : [];

    const hasTags = showTags && tags.length > 0;
    const hasBio = showBio && description.trim().length > 0;

    const photoUrl = safeImageUrl(
        bookData.photoUrl,
        baseUrl
    );

    const cardLink = document.createElement('a');

    cardLink.href =
        `legado://import/addToBookshelf?src=${
            baseUrl
        }/book/${bookId},{"origin":"汉化论坛Top"}`;

    cardLink.style.cssText =
        'text-decoration:none;color:inherit;display:block';

    cardLink.innerHTML = `
        <div class="book-card">
            <div class="book-card-header">
                <div class="book-cover">
                    <img
                        ${photoUrl ? `src="${escapeHTML(photoUrl)}"` : ''}
                        alt="${escapeHTML(title)}"
                        loading="lazy"
                    >
                </div>

                <div class="book-info">
                    <div
                        class="book-title"
                        title="${escapeHTML(title)}"
                    >${escapeHTML(title)}
                        ${bookData.platform === 'upload' ? `<span class="upload-tag">上传书</span>` : ''}
                    </div>

                    <div class="book-author">
                        作者:${escapeHTML(authorName)}
                        ${bookData.platform === 'upload' && bookData.uploaderUsername ? `
                            <span class="uploader-info">上传者:${escapeHTML(bookData.uploaderUsername)}</span>
                        ` : ''}
                    </div>

                    <div class="book-stats">
                        <div class="book-stat-item">
                            <svg class="book-stat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
                            <span>${
                                formatNumber(bookData.sourceFavoriteCount)
                            }</span>
                        </div>

                        <div class="book-stat-item">
                            <svg class="book-stat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                            <span>${
                                formatNumber(bookData.novelRead)
                            }</span>
                        </div>

                        ${bookData.is_adult ? `
                            <span class="book-stat-item adult-content-warning">R18</span>
                        ` : ''}
                    </div>
                </div>
            </div>

            ${hasTags ? `
                <div class="book-tags-section show">
                    <div class="book-tags">
                        ${tags.map(tag => `
                            <span class="book-tag">${
                                escapeHTML(
                                    typeof tag === 'string'
                                        ? tag
                                        : tag.name || ''
                                )
                            }</span>
                        `).join('')}
                    </div>
                </div>
            ` : ''}

            ${hasBio ? `
                <div class="book-description show">
                    <div
                        class="book-description-content"
                        title="${escapeHTML(description)}"
                    >${
                        escapeHTML(description).replace(/\n/g, '<br>')
                    }</div>
                </div>
            ` : ''}
        </div>
    `;

    const image = cardLink.querySelector('.book-cover img');

    const setFallback = () => {
        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg"
                 width="60" height="80">
                <rect width="60" height="80" fill="#f1f5f9"/>
                <text
                    x="30"
                    y="42"
                    text-anchor="middle"
                    font-family="sans-serif"
                    font-size="12"
                    fill="#94a3b8"
                >Cover</text>
            </svg>
        `;

        image.src =
            'data:image/svg+xml;charset=utf-8,' +
            encodeURIComponent(svg);
    };

    image.addEventListener('error', setFallback, { once: true });

    if (!photoUrl) {
        setFallback();
    }

    element.replaceChildren(cardLink);
}

const markdownExtensions = [
    {
        name: 'commentFold', level: 'block',
        start: text => /\[fold:/.exec(text)?.index,
        tokenizer(text) {
            const opener = /^\[fold:([^\]\n]+)\]/.exec(text);
            if (!opener) return;
            const parts = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n|(`+)|\[(fold:[^\]\n]+|\/fold)\]/gm;
            parts.lastIndex = opener[0].length;
            let depth = 1;
            for (let match; (match = parts.exec(text));) {
                const [raw, fence, ticks, tag] = match;
                if (fence) {
                    const close = new RegExp(`^[ \\t]{0,3}${fence[0]}{${fence.length},}[ \\t]*(?=\\n|$)`, 'gm');
                    close.lastIndex = parts.lastIndex;
                    if (!close.test(text)) return;
                    parts.lastIndex = close.lastIndex;
                } else if (ticks) {
                    const close = /`+/g;
                    close.lastIndex = parts.lastIndex;
                    for (let run; (run = close.exec(text));) {
                        if (run[0].length !== ticks.length) continue;
                        parts.lastIndex = close.lastIndex;
                        break;
                    }
                } else if (tag !== '/fold') {
                    depth++;
                } else if (--depth === 0) {
                    return {
                        type: 'commentFold', raw: text.slice(0, match.index + raw.length),
                        title: opener[1], body: text.slice(opener[0].length, match.index).trim()
                    };
                }
            }
        },
        renderer: token => markdownSlot(token, 'div')
    },
    {
        name: 'commentBook', level: 'inline',
        start: text => /\[bookid:/i.exec(text)?.index,
        tokenizer(text) {
            const match = /^\[bookid:(\d+)(?:\s*\|\s*([a-z,\s]+))?\]/i.exec(text);
            if (!match) return;
            return {
                type: 'commentBook', raw: match[0], id: match[1],
                options: (match[2] || '').toLowerCase().split(',').map(option => option.trim())
            };
        },
        renderer: token => markdownSlot(token, 'span')
    },
    {
        name: 'commentSpoiler', level: 'inline',
        start: text => text.indexOf('||'),
        tokenizer(text) {
            const match = /^\|\|([^|]+)\|\|/.exec(text);
            if (!match) return;
            return {
                type: 'commentSpoiler', raw: match[0],
                tokens: this.lexer.inlineTokens(match[1])
            };
        },
        renderer(token) {
            return markdownSlot(token, 'span', this.parser.parseInline(token.tokens));
        }
    }
];
const markdownParser = window.marked?.Marked
    ? new window.marked.Marked().use({ breaks: true, gfm: true, extensions: markdownExtensions })
    : null;

let markdownSlots;
function markdownSlot(token, tag, inner = '') {
    const key = `${makeId('slot')}-${Math.random().toString(36).slice(2)}`;
    markdownSlots.set(key, token);
    return `<${tag} data-comment-slot="${key}">${inner}</${tag}>`;
}

function fillMarkdown(container, text) {
    const input = String(text ?? '');
    container.classList.remove('markdown-plain');
    if (!input || !window.DOMPurify || !markdownParser) {
        if (input) container.classList.add('markdown-plain');
        container.textContent = input;
        return;
    }

    const slots = new Map();
    markdownSlots = slots;
    let fragment;
    try {
        fragment = window.DOMPurify.sanitize(markdownParser.parse(input), {
            RETURN_DOM_FRAGMENT: true,
            USE_PROFILES: { html: true },
            FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'button'],
            FORBID_ATTR: ['style', 'class', 'id', 'name', 'srcset', 'hidden'],
            ALLOW_DATA_ATTR: false,
            ADD_ATTR: ['data-comment-slot']
        });
    } catch (error) {
        console.error('评论排版失败:', error);
        container.classList.add('markdown-plain');
        container.textContent = input;
        return;
    } finally {
        markdownSlots = null;
    }

    fragment.querySelectorAll('input').forEach(input => {
        if (input.type !== 'checkbox' || !input.disabled) input.remove();
    });
    fragment.querySelectorAll('img').forEach(image => {
        image.loading = 'lazy';
        image.decoding = 'async';
    });
    const pendingCards = [];
    for (const slot of fragment.querySelectorAll('[data-comment-slot]')) {
        const key = slot.getAttribute('data-comment-slot');
        slot.removeAttribute('data-comment-slot');
        const token = slots.get(key);
        if (!token) continue;
        slots.delete(key);
        if (token.type === 'commentFold') {
            slot.className = 'fold-container';
            const panel = document.createElement('div');
            const button = document.createElement('button');
            panel.className = 'fold-content';
            button.className = 'fold-header';
            button.textContent = token.title;
            slot.replaceChildren(button, panel);
            bindDisclosure(button, panel, () => fillMarkdown(panel, token.body));
        } else if (token.type === 'commentBook') {
            slot.className = 'book-card-placeholder';
            pendingCards.push([slot, token]);
        } else {
            slot.className = 'spoiler';
        }
    }
    container.replaceChildren(fragment);
    for (const [slot, token] of pendingCards) {
        loadBookCard(token.id, slot, globalConfig.baseUrl,
            token.options.includes('tag'), token.options.includes('bio'), globalConfig.userToken);
    }
}

function bindDisclosure(button, panel, mount, onToggle) {
    let mounted = false;
    panel.id = makeId('panel');
    button.type = 'button';
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
        const expanded = button.classList.toggle('expanded');
        button.setAttribute('aria-expanded', String(expanded));
        panel.classList.toggle('expanded', expanded);
        if (expanded && !mounted) {
            mount();
            mounted = true;
        }
        onToggle?.(expanded);
    });
}

let spoilerTouch = null;
let spoilerTimer;
let spoilerSuppressClickUntil = 0;

function clearSpoilerPress() {
    clearTimeout(spoilerTimer);
    if (spoilerTouch) {
        spoilerTouch.spoiler.classList.remove('temp-show');
        spoilerTouch = null;
    }
}

function initSpoilerHandling() {
    document.addEventListener('touchstart', event => {
        const spoiler = event.target?.closest?.('.spoiler');
        if (!spoiler) return;
        clearSpoilerPress();
        if (spoiler.classList.contains('revealed') || event.touches.length !== 1) return;
        const touch = event.changedTouches[0];
        spoilerTouch = { spoiler, touch };
        spoilerTimer = setTimeout(() => spoiler.classList.add('temp-show'), PRESS_DURATION);
    }, { passive: true });

    document.addEventListener('touchmove', event => {
        if (!spoilerTouch) return;
        const current = Array.from(event.touches).find(
            point => point.identifier === spoilerTouch.touch.identifier
        );
        if (!current || event.touches.length !== 1 ||
            Math.hypot(
                current.clientX - spoilerTouch.touch.clientX,
                current.clientY - spoilerTouch.touch.clientY
            ) > MOVE_THRESHOLD) {
            clearSpoilerPress();
        }
    }, { passive: true });

    document.addEventListener('touchend', event => {
        if (!spoilerTouch) return;
        const spoiler = spoilerTouch.spoiler;
        const wasHeld = spoiler.classList.contains('temp-show');
        clearSpoilerPress();
        if (!wasHeld) return;
        if (event.cancelable) event.preventDefault();
        spoilerSuppressClickUntil = Date.now() + 500;
    }, { passive: false });

    document.addEventListener('touchcancel', () => {
        if (spoilerTouch) clearSpoilerPress();
    }, { passive: true });

    document.addEventListener('click', event => {
        const spoiler = event.target?.closest?.('.spoiler');
        if (!spoiler) return;
        if (spoiler.classList.contains('revealed')) return;
        event.preventDefault();
        if (Date.now() >= spoilerSuppressClickUntil) spoiler.classList.add('revealed');
    });
}

function initCommentActionsDelegation() {
    const list = getUIElement('commentsList');
    if (!list) return;

    list.addEventListener('click', event => {
        const target = event.target;
        const item = target.closest('.comment-item, .reply-item');
        if (!item) return;

        const replyButton = target.closest('.reply-btn');
        if (replyButton) {
            openInputPanel('reply', item.dataset.root, item.dataset.authorName);
            return;
        }

        const deleteButton = target.closest('.delete');
        if (deleteButton) {
            deleteEntry(
                item.dataset.id,
                item.dataset.root,
                item.dataset.isReply === 'true',
                deleteButton
            );
            return;
        }

        const blockButton = target.closest('.block-btn');
        if (blockButton) {
            blockUser(item.dataset.authorId, item.dataset.authorName, blockButton);
            return;
        }

        const statButton = target.closest('.stat-item');
        if (statButton) {
            const reaction = statButton.classList.contains('helpful')
                ? 'helpful'
                : 'not_helpful';
            handleReaction(item, statButton, reaction);
        }
    });
}

async function handleReaction(item, button, reaction) {
    if (button.disabled) return;
    const config = globalConfig;
    if (!config.userToken) {
        showToast('请先登录后再进行操作', 'error');
        return;
    }

    const buttons = {
        helpful: item.querySelector('.stat-item.helpful'),
        not_helpful: item.querySelector('.stat-item.not-helpful')
    };
    for (const control of Object.values(buttons)) control.disabled = true;

    const isReply = item.dataset.isReply === 'true';
    const path = isReply
        ? `${encodeURIComponent(item.dataset.root)}/replies/${encodeURIComponent(item.dataset.id)}`
        : encodeURIComponent(item.dataset.id);

    try {
        const result = await requestJSON(`${config.baseUrl}/api/comments/${path}/reactions`, {
            method: 'POST',
            headers: { ...createAuthHeaders(config.userToken), 'Content-Type': 'application/json' },
            body: JSON.stringify({ reaction_type: reaction })
        });
        if (!result.success || !result.counts) throw new Error(result.message || '操作失败');
        const serverReactions = Array.isArray(result.userReactions) ? result.userReactions : result.user_reactions;
        for (const [type, control] of Object.entries(buttons)) {
            const wasActive = control.classList.contains('active');
            const active = Array.isArray(serverReactions)
                ? serverReactions.includes(type)
                : type === reaction ? !wasActive : wasActive;
            control.classList.toggle('active', active);
            control.setAttribute('aria-pressed', String(active));
            control.innerHTML = `${active ? ICONS[type].filled : ICONS[type].outline}
                <span class="count">${Number(result.counts[type]) || 0}</span>`;
        }
    } catch (error) {
        if (item.isConnected) showToast('操作失败: ' + error.message, 'error');
    } finally {
        for (const control of Object.values(buttons)) control.disabled = false;
    }
}

function renderComment(comment, rootId = null) {
    const isReply = rootId !== null;
    const currentRootId = isReply ? rootId : comment.id;
    const authorName = String(comment.authorName || '匿名用户');
    const initial = Array.from(authorName)[0] || '?';
    const isOwnComment = currentUserId !== null && String(comment.authorId) === String(currentUserId);
    const avatarUrl = safeImageUrl(comment.authorAvatar);
    const frameUrl = safeImageUrl(comment.authorAvatarFrame);

    const variants = isReply ? {
        item: 'reply-item',
        avatar: 'reply-avatar',
        avatarContainer: 'reply-avatar-container',
        avatarFrame: 'reply-avatar-frame',
        info: 'reply-info',
        author: 'reply-author',
        time: 'reply-time',
        header: 'reply-header',
        badgesSection: 'reply-badges-section',
        badgesContainer: 'reply-badges-container',
        stats: 'reply-stats',
        actions: 'reply-actions',
        content: 'reply-content',
        deleteButton: 'delete-reply-btn'
    } : {
        item: 'comment-item',
        avatar: 'user-avatar',
        avatarContainer: 'user-avatar-container',
        avatarFrame: 'avatar-frame',
        info: 'user-info',
        author: 'comment-author',
        time: 'comment-time',
        header: 'comment-header',
        badgesSection: 'badges-section',
        badgesContainer: 'badges-container',
        stats: 'comment-stats',
        actions: 'comment-actions',
        content: 'comment-content',
        deleteButton: 'delete-comment-btn'
    };

    const avatarContent = avatarUrl
        ? `<img loading="lazy" decoding="async" src="${escapeHTML(avatarUrl)}" alt="${escapeHTML(authorName)}">`
        : escapeHTML(initial);

    const frameHTML = frameUrl
        ? `<img loading="lazy" decoding="async" src="${escapeHTML(frameUrl)}" class="${variants.avatarFrame}" alt="">`
        : '';

    const blockHTML = !isOwnComment && currentUserId !== null && comment.authorId != null
        ? `<button class="block-btn" type="button" aria-label="屏蔽 ${escapeHTML(authorName)}" title="屏蔽该用户">${BLOCK_ICON}</button>`
        : '';

    let badgesHTML = '';
    if (Array.isArray(comment.authorBadges) && comment.authorBadges.length > 0) {
        const badgeItems = comment.authorBadges
            .filter(badge => badge && typeof badge === 'object')
            .map(badge => renderSourceBadge(badge, isReply))
            .join('');
        badgesHTML = `
            <div class="${variants.badgesSection}">
                <div class="${variants.badgesContainer}">
                    ${badgeItems}
                </div>
            </div>
        `;
    }

    const reactions = Array.isArray(comment.userReactions) ? comment.userReactions : [];
    const helpfulActive = reactions.includes('helpful');
    const notHelpfulActive = reactions.includes('not_helpful');

    const statsHTML = `
        <div class="${variants.stats}">
            <button class="stat-item helpful ${helpfulActive ? 'active' : ''}" type="button" aria-label="有帮助" aria-pressed="${helpfulActive}">
                ${helpfulActive ? ICONS.helpful.filled : ICONS.helpful.outline}
                <span class="count">${Number(comment.helpfulCount) || 0}</span>
            </button>
            <button class="stat-item not-helpful ${notHelpfulActive ? 'active' : ''}" type="button" aria-label="没有帮助" aria-pressed="${notHelpfulActive}">
                ${notHelpfulActive ? ICONS.not_helpful.filled : ICONS.not_helpful.outline}
                <span class="count">${Number(comment.notHelpfulCount) || 0}</span>
            </button>
        </div>
    `;

    const replyToHTML = isReply && comment.replyToName
        ? `<div class="reply-to-tag">@ ${escapeHTML(comment.replyToName)}</div>`
        : '';

    const deleteHTML = isOwnComment
        ? `<button class="action-btn delete ${variants.deleteButton}" type="button">🗑️ 删除</button>`
        : '';

    const actionsHTML = `
        <div class="${variants.actions}">
            <div class="action-btns-group">
                <button class="action-btn reply-btn" type="button">💬 回复</button>
                ${deleteHTML}
            </div>
            ${statsHTML}
        </div>
    `;

    const template = document.createElement('template');
    template.innerHTML = `
        <article
            class="${variants.item}"
            data-id="${escapeHTML(comment.id ?? '')}"
            data-root="${escapeHTML(currentRootId ?? '')}"
            data-is-reply="${isReply}"
            ${comment.authorId != null ? `data-author-id="${escapeHTML(comment.authorId)}"` : ''}
            data-author-name="${escapeHTML(authorName)}"
        >
            ${replyToHTML}
            <div class="${variants.header}">
                <div class="${variants.avatarContainer}">
                    <div class="${variants.avatar}${avatarUrl ? ' has-image' : ''}">
                        ${avatarContent}
                    </div>
                    ${frameHTML}
                </div>
                <div class="${variants.info}">
                    <div class="author-line">
                        <span class="${variants.author}">${escapeHTML(authorName)}</span>
                        ${blockHTML}
                    </div>
                    <span class="${variants.time}">${escapeHTML(comment.createdAt || '')}</span>
                </div>
            </div>
            ${badgesHTML}
            <div class="${variants.content}"></div>
            ${actionsHTML}
        </article>
    `;

    const item = template.content.firstElementChild;
    fillMarkdown(item.querySelector(`.${variants.content}`), comment.content);
    appendReplies(item, comment.replies, currentRootId, isReply);
    return item;
}

function appendReplies(item, replies, rootId, isReply) {
    if (!Array.isArray(replies) || !replies.length) return;
    const panel = document.createElement('div');
    panel.className = 'replies-container';
    const mount = () => {
        const fragment = document.createDocumentFragment();
        for (const reply of replies) fragment.append(renderComment(reply, rootId));
        panel.append(fragment);
    };
    if (isReply) {
        panel.classList.add('expanded');
        mount();
    } else {
        const toggle = document.createElement('div');
        toggle.className = 'replies-toggle';
        toggle.innerHTML = `
            <button class="replies-toggle-btn" type="button">
                <span class="replies-toggle-pill">
                    <span class="replies-toggle-label">展开回复</span>
                    <span class="reply-count">${replies.length}</span>
                    <svg class="replies-toggle-arrow" viewBox="0 0 24 24" fill="none"
                         stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
                         stroke-linejoin="round" aria-hidden="true">
                        <path d="m6 9 6 6 6-6"></path>
                    </svg>
                </span>
            </button>`;
        const label = toggle.querySelector('.replies-toggle-label');
        bindDisclosure(toggle.firstElementChild, panel, mount, expanded => {
            label.textContent = expanded ? '收起回复' : '展开回复';
        });
        item.append(toggle);
    }
    item.append(panel);
}

function clearReview() {
    const previous = review;
    review = null;
    previous?.abort.abort();
    previous?.observer?.disconnect();
    const button = getUIElement('commentsMore');
    if (button) button.hidden = true;
}

function renderReviewError(message) {
    const error = document.createElement('div');
    error.className = 'error';
    error.textContent = message;
    getUIElement('commentsList').replaceChildren(error);
}

function refreshReview() {
    clearReview();
    const { baseUrl, bookId, chapterId, bookName, chapterName, userToken } = globalConfig;
    const params = new URLSearchParams({ type: chapterId ? 'chapter' : 'book', book_id: bookId, limit: '10' });
    if (chapterId) params.set('chapter_id', chapterId);
    review = {
        url: `${baseUrl}/api/comments?${params}`,
        headers: createAuthHeaders(userToken),
        abort: new AbortController(),
        observer: null,
        page: 0,
        pages: 1,
        loading: false
    };
    getUIElement('bookTitle').textContent = bookName;
    getUIElement('chapterTitle').textContent = chapterName || '书评';
    return loadMoreComments(review);
}

function observeNextPage(state) {
    const button = getUIElement('commentsMore');
    state.observer?.disconnect();
    button.hidden = state.page >= state.pages;
    button.disabled = false;
    button.textContent = '加载更多评论';
    if (button.hidden || typeof IntersectionObserver !== 'function') return;
    state.observer ||= new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) loadMoreComments(state);
    }, { rootMargin: '200px' });
    state.observer.observe(button);
}

async function loadMoreComments(state = review) {
    if (!state || state !== review || state.loading || state.page >= state.pages) return;
    const list = getUIElement('commentsList');
    const button = getUIElement('commentsMore');
    const page = state.page + 1;
    state.loading = true;
    state.observer?.disconnect();
    button.disabled = true;
    button.textContent = '正在加载更多评论…';
    if (page === 1) {
        button.hidden = true;
        list.innerHTML = '<div class="loading">加载评论中…</div>';
    }

    let loaded = false;
    try {
        const data = await requestJSON(`${state.url}&page=${page}`, {
            headers: state.headers, signal: state.abort.signal
        });
        if (state !== review) return;
        if (data.success === false) throw new Error(data.message || '加载失败');

        const comments = Array.isArray(data.comments) ? data.comments : [];
        if (comments.length) {
            const fragment = document.createDocumentFragment();
            for (const comment of comments) fragment.append(renderComment(comment));
            if (page === 1 || list.firstElementChild?.classList.contains('no-comments')) {
                list.replaceChildren(fragment);
            } else {
                list.append(fragment);
            }
        } else if (page === 1) {
            list.innerHTML = '<div class="no-comments"><div class="no-comments-icon">💬</div><div class="no-comments-text">暂无评论</div></div>';
        }

        state.page = page;
        state.pages = Math.max(page, Number(data.pagination?.pages) || state.pages);
        loaded = true;
    } catch (error) {
        if (state !== review) return;
        console.error('加载评论失败:', error);
        if (page === 1) renderReviewError('加载失败，请重试');
        else showToast('加载更多评论失败: ' + error.message, 'error');
    } finally {
        if (state === review) {
            state.loading = false;
            if (loaded) observeNextPage(state);
            else {
                button.hidden = false;
                button.disabled = false;
                button.textContent = '重试加载评论';
            }
        }
    }
}

function toggleCover(coverUrl) {
    const coverBox = getUIElement('coverBox');
    const coverImage = getUIElement('coverImage');

    if (!coverBox || !coverImage) return;

    const expanded = coverBox.classList.toggle('expanded');
    getUIElement('headerBox').setAttribute('aria-expanded', String(expanded));
    if (!expanded) return;

    const url = safeImageUrl(coverUrl);

    if (url) {
        coverImage.src = url;
    } else {
        const isDark = window.matchMedia(
            '(prefers-color-scheme: dark)'
        ).matches;

        const background = isDark ? '#333' : '#f1f5f9';
        const foreground = isDark ? '#666' : '#94a3b8';

        const svg = `
            <svg width="300" height="400"
                 xmlns="http://www.w3.org/2000/svg">
                <rect
                    width="100%"
                    height="100%"
                    fill="${background}"
                />
                <text
                    x="50%"
                    y="50%"
                    font-family="sans-serif"
                    font-size="40"
                    fill="${foreground}"
                    text-anchor="middle"
                    dominant-baseline="middle"
                    style="writing-mode:vertical-rl"
                >暂无封面</text>
            </svg>
        `;

        coverImage.src =
            'data:image/svg+xml;charset=utf-8,' +
            encodeURIComponent(svg);
    }
}

function initFabMenu() {
    const main = getUIElement('fabMain');
    const options = getUIElement('fabOptions');
    const fabJump = getUIElement('fabJump');
    const fabComment = getUIElement('fabComment');

    if (!main || !options || !fabJump || !fabComment) return;

    const setExpanded = expanded => {
        main.classList.toggle('active', expanded);
        main.setAttribute('aria-expanded', String(expanded));
        main.setAttribute('aria-label', expanded ? '收起快捷菜单' : '展开快捷菜单');
        options.hidden = !expanded;
    };
    main.addEventListener('click', () => setExpanded(options.hidden));
    fabJump.addEventListener('click', () => {
        setExpanded(false);
        if (globalConfig.detailUrl) window.location.href = globalConfig.detailUrl;
    });
    fabComment.addEventListener('click', () => {
        setExpanded(false);
        openInputPanel('comment');
    });
}

function insertAtCursor(textarea, text, offset = 0) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;

    textarea.value =
        value.slice(0, start) +
        text +
        value.slice(end);

    textarea.selectionStart =
        textarea.selectionEnd =
        start + offset;

    textarea.focus();
}

function initMarkdownShortcuts() {
    const field = getUIElement('inputField');
    const markdownShortcuts = getUIElement('markdownShortcuts');
    if (!field || !markdownShortcuts) return;

    markdownShortcuts
        .addEventListener('click', event => {
            const button = event.target.closest('.shortcut-btn');
            if (!button) return;

            const selected = field.value.substring(
                field.selectionStart,
                field.selectionEnd
            );

            let text = '';
            let offset = 0;

            switch (button.dataset.syntax) {
                case 'bold':
                    text = `**${selected || '粗体文本'}**`;
                    offset = selected ? text.length : 2;
                    break;

                case 'italic':
                    text = `*${selected || '斜体文本'}*`;
                    offset = selected ? text.length : 1;
                    break;

                case 'code-inline':
                    text = `\`${selected || '代码'}\``;
                    offset = selected ? text.length : 1;
                    break;

                case 'code-block':
                    text =
                        '\n```\n' +
                        (selected || '// 代码块') +
                        '\n```\n';

                    offset = selected ? text.length - 4 : 5;
                    break;

                case 'blockquote':
                    text = `> ${selected || '引用内容'}`;
                    offset = selected ? text.length : 2;
                    break;

                case 'list':
                    text = `- ${selected || '列表项'}`;
                    offset = selected ? text.length : 2;
                    break;

                case 'link':
                    text =
                        `[${selected || '链接文本'}]` +
                        '(https://example.com)';

                    offset = selected ? text.length : 1;
                    break;

                case 'image':
                    text =
                        `![${selected || '图片描述'}]` +
                        '(https://example.com/image.jpg)';

                    offset = 2;
                    break;

                case 'bookid':
                    text = '[bookid:353686|tag,bio]';
                    offset = 8;
                    break;

                case 'fold':
                    text = '[fold:点击展开]折叠内容[/fold]';
                    offset = 6;
                    break;

                case 'spoiler':
                    text = '||剧透内容||';
                    offset = 2;
                    break;

                default:
                    return;
            }

            insertAtCursor(field, text, offset);
        });
}

function setInputTab(tab) {
    inputTabButtons ??= document.querySelectorAll('.input-tab-btn');
    inputTabContents ??= document.querySelectorAll('.input-tab-content');

    inputTabButtons.forEach(button => {
        button.classList.toggle(
            'active',
            button.dataset.tab === tab
        );
    });

    inputTabContents.forEach(content => {
        content.classList.toggle(
            'active',
            content.dataset.tabContent === tab
        );
    });

    getUIElement('markdownShortcuts')
        .classList.toggle('hidden', tab === 'preview');
}

function openInputPanel(mode, commentId = null, authorName = null) {
    const overlay = getUIElement('inputOverlay');
    const title = getUIElement('inputTitle');
    const subtitle = getUIElement('inputSubtitle');
    const field = getUIElement('inputField');
    const inputPreview = getUIElement('inputPreview');

    if (!overlay || !title || !subtitle || !field || !inputPreview) return;

    editor = { mode, commentId, authorName };

    if (mode === 'comment') {
        title.textContent = globalConfig.chapterId
            ? '发表章评'
            : '发表书评';

        subtitle.textContent = '分享你的想法';
    } else {
        title.textContent = '回复评论';
        subtitle.textContent = `@ ${authorName || ''}`;
    }

    field.value = '';

    setInputTab('edit');

    inputPreview.replaceChildren();
    document.body.classList.add('editor-open');
    overlay.classList.add('active');
    field.focus();
}

function closeInputPanel() {
    if (!editor) return;
    editor = null;
    getUIElement('inputField').blur();
    getUIElement('inputOverlay').classList.remove('active');
    getUIElement('inputPreview').replaceChildren();
    document.body.classList.remove('editor-open');
}

async function submitInput() {
    const draft = editor;
    const config = globalConfig;
    const button = getUIElement('inputSubmit');
    if (!draft || button.disabled) return;
    const content = getUIElement('inputField').value.trim();
    if (!content) {
        showToast('请输入内容', 'error');
        return;
    }
    if (!config.userToken) {
        showToast('未登录，无法发表评论', 'error');
        return;
    }

    const isReply = draft.mode === 'reply';
    const chapterId = config.chapterId;
    const url = config.baseUrl + '/api/comments' + (isReply
        ? `/${encodeURIComponent(draft.commentId)}/replies`
        : '');
    const body = isReply
        ? { content, reply_to_name: draft.authorName }
        : { content, book_id: config.bookId, type: chapterId ? 'chapter' : 'book',
            ...(chapterId ? { chapter_id: chapterId } : {}) };

    button.disabled = true;
    button.textContent = '发送中…';
    try {
        const result = await requestJSON(url, {
            method: 'POST',
            headers: { ...createAuthHeaders(config.userToken), 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!result.success) throw new Error(result.message || '发表失败');
        if (config !== globalConfig) return;
        showToast('发表成功', 'success');
        if (editor === draft) closeInputPanel();
        await refreshReview();
    } catch (error) {
        if (config === globalConfig) showToast('发表失败: ' + error.message, 'error');
    } finally {
        button.disabled = false;
        button.textContent = '发送';
    }
}

function initInputPanel() {
    const overlay = getUIElement('inputOverlay');
    const inputCancel = getUIElement('inputCancel');
    const inputSubmit = getUIElement('inputSubmit');
    const inputPreview = getUIElement('inputPreview');
    const inputField = getUIElement('inputField');

    if (!overlay || !inputCancel || !inputSubmit || !inputPreview || !inputField) return;

    overlay.addEventListener('touchmove', event => {
        if (!event.target.closest('.input-panel')) {
            event.preventDefault();
        }
    }, { passive: false });

    overlay.addEventListener('click', event => {
        if (event.target === overlay) {
            closeInputPanel();
        }
    });

    inputCancel.addEventListener('click', closeInputPanel);
    inputSubmit.addEventListener('click', submitInput);

    inputTabButtons ??= document.querySelectorAll('.input-tab-btn');
    inputTabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const tab = button.dataset.tab;
            setInputTab(tab);
            if (tab === 'preview') {
                inputField.blur();
                fillMarkdown(inputPreview, inputField.value);
            } else {
                inputPreview.replaceChildren();
            }
        });
    });

    initMarkdownShortcuts();
}

async function deleteEntry(id, parentCommentId, isReply, button) {
    const label = isReply ? '回复' : '评论';
    if (button.disabled) return;
    if (!globalConfig.userToken) {
        showToast(`未登录，无法删除${label}`, 'error');
        return;
    }
    if (!confirm(`确定要删除这条${label}吗？`)) return;

    const config = globalConfig;
    const path = isReply
        ? `${encodeURIComponent(parentCommentId)}/replies/${encodeURIComponent(id)}`
        : encodeURIComponent(id);
    button.disabled = true;
    try {
        const result = await requestJSON(`${config.baseUrl}/api/comments/${path}`, {
            method: 'DELETE', headers: createAuthHeaders(config.userToken)
        });
        if (!result.success) throw new Error(result.message || '删除失败');
        if (config !== globalConfig) return;
        showToast('删除成功', 'success');
        await refreshReview();
    } catch (error) {
        if (config === globalConfig) showToast('删除失败: ' + error.message, 'error');
    } finally {
        button.disabled = false;
    }
}

let activeImageViewer = null;

function showImageViewer(target) {
    if (activeImageViewer) return;

    const src = target.currentSrc || target.getAttribute('src');
    if (!src) return;

    if (!window.Viewer) {
        showToast('图片查看组件尚未加载', 'error');
        return;
    }

    const source = document.createElement('img');
    source.src = src;
    source.alt = target.alt || '';

    const viewer = new window.Viewer(source, {
        navbar: false,
        title: false,
        keyboard: false,
        backdrop: 'static',
        toggleOnDblclick: false,
        movable: true,
        zoomOnTouch: true,

        toolbar: {
            zoomIn: 1,
            zoomOut: 1,
            oneToOne: 1,
            reset: 1,
            rotateLeft: 1,
            rotateRight: 1,
            flipHorizontal: 1,
            flipVertical: 1
        },

        hidden() {
            viewer.destroy();
            if (activeImageViewer === viewer) activeImageViewer = null;
        }
    });

    activeImageViewer = viewer;
    viewer.show();
}

function initImageViewer() {
    const excluded = '.avatar-frame, .reply-avatar-frame, .book-card, .viewer-container, .spoiler:not(.revealed):not(.temp-show)';

    document.addEventListener('click', event => {
        if (activeImageViewer || event.defaultPrevented || event.button !== 0) return;

        const path = event.composedPath ? event.composedPath() : [event.target];
        const target = path.find(node => node instanceof Element && node.tagName === 'IMG');

        if (!target || !target.isConnected || target.closest(excluded) ||
            path.some(node => node instanceof Element && node.matches(excluded))) return;

        if (target === getUIElement('coverImage') &&
            !getUIElement('coverBox')?.classList.contains('expanded')) return;

        showImageViewer(target);
    });
}

function initComments(config) {
    if (!Array.isArray(config)) {
        clearReview();
        closeInputPanel();
        globalConfig = {};
        bookCache.clear();
        renderReviewError('配置格式错误');
        return;
    }

    const baseUrl = String(config[0] || '').replace(/\/+$/, '');
    const bookName = config[1] || '未知书籍';
    const bookId = config[2] || '';
    const chapterName = config[3] || '';
    const chapterId = config[4] || '';
    const detailUrl = config[5] || '#';
    const coverUrl = config[6] || '';
    const userToken = config[7] || '';

    clearReview();
    closeInputPanel();
    bookCache.clear();
    getUIElement('coverBox')?.classList.remove('expanded');
    getUIElement('coverImage')?.removeAttribute('src');
    getUIElement('headerBox')?.setAttribute('aria-expanded', 'false');

    globalConfig = {
        baseUrl,
        bookName,
        bookId,
        chapterName,
        chapterId,
        detailUrl,
        coverUrl,
        userToken
    };

    currentUserId = parseUserToken(userToken);

    if (!uiInitialized) {
        uiInitialized = true;

        initSpoilerHandling();
        initCommentActionsDelegation();
        initFabMenu();
        initImageViewer();
        initInputPanel();

        getUIElement('headerBox').addEventListener('click', () => toggleCover(globalConfig.coverUrl));
        getUIElement('commentsMore').addEventListener('click', () => loadMoreComments());
    }

    if (!window.DOMPurify || !markdownParser) {
        showToast(
            '排版组件加载失败，评论将以纯文本显示',
            'error',
            5000
        );
    }

    if (baseUrl && bookId) {
        return refreshReview();
    } else {
        renderReviewError('缺少必要参数');
    }
}

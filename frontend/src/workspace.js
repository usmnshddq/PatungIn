import './style.css';
import { mountSplitBill } from './modules/split-bill.js';
import { mountReceiptScanner } from './modules/receipt-scanner.js';

document.querySelector('#app').innerHTML = `
  <header class="navbar">
    <div class="container nav-inner">
      <a href="/" class="brand">
        <img src="/logo-patungin.png" alt="Logo PatungIn" class="logo-image">
        <span>Patung<span class="brand-accent">In.</span></span>
      </a>

      <nav class="nav-links workspace-nav-links">
        <a href="/">Beranda</a>
        <a href="#split-bill" data-nav="split-bill">
          Split Bill Workspace
        </a>
        <a href="#scan-struk" data-nav="scan-struk">
          Scan Struk
        </a>
      </nav>

      <div class="nav-actions">
        <button class="mobile-menu" id="mobile-menu"
          aria-label="Buka menu" aria-expanded="false">
          ☰
        </button>

        <button class="theme-toggle" type="button"
          aria-label="Aktifkan mode gelap"
          title="Ganti tema">
          <svg class="theme-icon theme-moon" viewBox="0 0 24 24"
            aria-hidden="true">
            <path d="M20.2 15.4A8.5 8.5 0 0 1 8.6 3.8
            8.7 8.7 0 1 0 20.2 15.4Z"/>
          </svg>

          <svg class="theme-icon theme-sun" viewBox="0 0 24 24"
            aria-hidden="true">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42
            M17.65 17.65l1.42 1.42M2 12h2M20 12h2
            M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/>
          </svg>
        </button>
      </div>
    </div>

    <nav class="mobile-nav" id="mobile-nav">
      <a href="/">Beranda</a>
      <a href="#split-bill" data-nav="split-bill">
        Split Bill Workspace
      </a>
      <a href="#scan-struk" data-nav="scan-struk">
        Scan Struk
      </a>
    </nav>
  </header>

  <main>
    <div id="split-bill">
      <div id="workspace-mount"></div>
    </div>

    <section class="section" id="scan-struk">
      <div class="container">
        <div id="receipt-scanner"></div>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="container footer-inner">
      <p>Made with love · © 2026 PatungIn.</p>
    </div>
  </footer>
`;

/* MOUNT WORKSPACE */

const workspaceMount = document.querySelector('#workspace-mount');
const scannerContainer = document.querySelector('#receipt-scanner');

const splitBill = mountSplitBill(workspaceMount);

mountReceiptScanner(scannerContainer, async (file, recognizedText, ocrMeta) => {
  await splitBill.importOCRText(recognizedText, ocrMeta);
});

/* MOBILE MENU */

const menuButton = document.querySelector('#mobile-menu');
const mobileNav = document.querySelector('#mobile-nav');

menuButton.addEventListener('click', () => {
  const isOpen = mobileNav.classList.toggle('show');

  menuButton.setAttribute('aria-expanded', String(isOpen));
  menuButton.textContent = isOpen ? '✕' : '☰';
});

mobileNav.querySelectorAll('a').forEach(link => {
  link.addEventListener('click', () => {
    mobileNav.classList.remove('show');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.textContent = '☰';
  });
});

/* THEME TOGGLE */

const themeButton = document.querySelector('.theme-toggle');

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);

  if (themeButton) {
    const isDark = theme === 'dark';

    themeButton.setAttribute(
      'aria-label',
      isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'
    );
  }
}

const savedTheme = localStorage.getItem('patungin-theme') || 'light';
applyTheme(savedTheme);

themeButton?.addEventListener('click', () => {
  const currentTheme =
    document.documentElement.getAttribute('data-theme');

  const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';

  applyTheme(nextTheme);
  localStorage.setItem('patungin-theme', nextTheme);
});

/* ACTIVE NAVIGATION */

const sectionLinks = document.querySelectorAll(
  '.nav-links a[data-nav], .mobile-nav a[data-nav]'
);

const splitBillSection = document.querySelector('#split-bill');
const scanStrukSection = document.querySelector('#scan-struk');

function setActiveNav(sectionId) {
  sectionLinks.forEach(link => {
    const isActive = link.dataset.nav === sectionId;

    link.classList.toggle('active', isActive);

    if (isActive) {
      link.setAttribute('aria-current', 'location');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

function updateActiveNavigation() {
  const scrollY = window.scrollY;
  const documentHeight = document.documentElement.scrollHeight;
  const viewportBottom = scrollY + window.innerHeight;

  if (viewportBottom >= documentHeight - 5) {
    setActiveNav('scan-struk');
    return;
  }

  const navbar = document.querySelector('.navbar');
  const activationPoint =
    navbar.getBoundingClientRect().height + 25;

  const scanTop = scanStrukSection.getBoundingClientRect().top;

  if (scanTop <= activationPoint) {
    setActiveNav('scan-struk');
  } else {
    setActiveNav('split-bill');
  }
}

let navigationFrame = null;

function requestNavigationUpdate() {
  if (navigationFrame !== null) return;

  navigationFrame = requestAnimationFrame(() => {
    updateActiveNavigation();
    navigationFrame = null;
  });
}

window.addEventListener('scroll', requestNavigationUpdate, {
  passive: true
});

window.addEventListener('resize', requestNavigationUpdate);
window.addEventListener('load', requestNavigationUpdate);

if ('ResizeObserver' in window) {
  const contentObserver = new ResizeObserver(() => {
    requestNavigationUpdate();
  });

  contentObserver.observe(workspaceMount);
  contentObserver.observe(scannerContainer);
}

updateActiveNavigation();
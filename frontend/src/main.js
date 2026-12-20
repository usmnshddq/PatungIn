import './style.css';

document.querySelector('#app').innerHTML = `
  <header class="navbar">
    <div class="container nav-inner">
      <a href="/" class="brand">
        <img src="/logo-patungin.png" alt="Logo PatungIn" class="logo-image">
        <span>Patung<span class="brand-accent">In.</span></span>
      </a>

      <nav class="nav-links">
        <a href="/" data-nav="home">Beranda</a>
        <a href="#fitur" data-nav="fitur">Fitur</a>
        <a href="#cara-kerja" data-nav="cara-kerja">Cara Kerja</a>
        <a href="#tentang" data-nav="tentang">Tentang</a>
        <a href="/workspace.html">Mulai Hitung</a>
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
      <a href="/" data-nav="home">Beranda</a>
      <a href="#fitur" data-nav="fitur">Fitur</a>
      <a href="#cara-kerja" data-nav="cara-kerja">Cara Kerja</a>
      <a href="#tentang" data-nav="tentang">Tentang</a>
      <a href="/workspace.html">Mulai Hitung</a>
    </nav>
  </header>

  <main>
    <section class="hero">
      <div class="container hero-grid">
        <div class="hero-content">
          <div class="eyebrow">
            <span class="eyebrow-dot"></span>
            SOLUSI PATUNGAN ANAK KOS
          </div>

          <h1>
            Makan Bareng,<br>
            <span class="gradient-text">Bayar Gampang.</span>
          </h1>

          <p class="hero-description">
            Nggak perlu lagi pusing menghitung tagihan teman.
            PatungIn bantu bagi biaya makan secara adil,
            cepat, dan transparan.
          </p>

          <div class="hero-actions">
            <a href="/workspace.html" class="btn btn-primary">
              Mulai Hitung Gratis
            </a>

            <a href="#cara-kerja" class="btn btn-secondary">
              Pelajari Cara Kerja
            </a>
          </div>
        </div>

        <div class="hero-visual">
          <div class="decor decor-one"></div>
          <div class="decor decor-two"></div>

          <div class="bill-card">
            <div class="bill-header">
              <div>
                <span class="bill-label">PREVIEW TAGIHAN</span>
                <h3>Makan Malam 🍜</h3>
                <p>Warkop Pak Budi · 3 orang</p>
              </div>
              <span class="bill-status">● Selesai</span>
            </div>

            <div class="bill-divider"></div>

            <div class="bill-person">
              <div class="person-info">
                <div class="avatar avatar-purple">B</div>
                <div>
                  <strong>Budi</strong>
                  <small>Ayam Geprek</small>
                </div>
              </div>
              <strong class="price">Rp18.500</strong>
            </div>

            <div class="bill-person">
              <div class="person-info">
                <div class="avatar avatar-orange">A</div>
                <div>
                  <strong>Andi</strong>
                  <small>Ayam Bakar</small>
                </div>
              </div>
              <strong class="price">Rp21.000</strong>
            </div>

            <div class="bill-person">
              <div class="person-info">
                <div class="avatar avatar-pink">S</div>
                <div>
                  <strong>Sinta</strong>
                  <small>Es Teh + Mie</small>
                </div>
              </div>
              <strong class="price">Rp16.500</strong>
            </div>

            <div class="bill-divider"></div>

            <div class="bill-total">
              <span>Total Tagihan</span>
              <strong>Rp56.000</strong>
            </div>

            <div class="bill-message">
              <span>✦</span>
              Pembagian tagihan otomatis dan transparan.
            </div>

            <div class="bill-copy">
              <span>▣</span> Salin Pesan Tagihan
            </div>
          </div>

          <div class="floating-badge">
            <span>✦</span>
            Split bill jadi mudah!
          </div>
        </div>
      </div>
    </section>

    <section class="section features-section" id="fitur">
      <div class="container">
        <div class="section-heading">
          <span class="section-label">FITUR UNGGULAN</span>
          <h2>
            Semua urusan patungan,<br>
            <span class="gradient-text">jadi lebih sederhana.</span>
          </h2>
          <p>
            Dari menghitung makanan sampai membagikan tagihan,
            semua bisa dilakukan dalam satu tempat.
          </p>
        </div>

        <div class="feature-grid">
          <article class="feature-card">
            <div class="feature-icon purple-bg">▦</div>
            <h3>Hitung Otomatis</h3>
            <p>
              Masukkan menu dan nama teman.
              PatungIn menghitung total pembayaran masing-masing.
            </p>
            <span class="feature-tag">Smart Calculation</span>
          </article>

          <article class="feature-card">
            <div class="feature-icon orange-bg">▧</div>
            <h3>Scan Struk</h3>
            <p>
              Ambil foto struk atau unggah screenshot
              pesanan untuk mempercepat input data.
            </p>
            <span class="feature-tag">AI Receipt Scanner</span>
          </article>

          <article class="feature-card">
            <div class="feature-icon pink-bg">✦</div>
            <h3>AI Assistant</h3>
            <p>
              Bantu membaca informasi pesanan dan
              mempermudah pengelolaan tagihan.
            </p>
            <span class="feature-tag">AI Powered</span>
          </article>

          <article class="feature-card">
            <div class="feature-icon green-bg">↗</div>
            <h3>Bagikan ke WhatsApp</h3>
            <p>
              Buat pesan tagihan yang rapi dan
              siap dibagikan ke grup WhatsApp.
            </p>
            <span class="feature-tag">Easy Sharing</span>
          </article>
        </div>
      </div>
    </section>

    <section class="section how-section" id="cara-kerja">
      <div class="container">
        <div class="section-heading">
          <span class="section-label">CARA KERJA</span>
          <h2>
            Empat langkah,<br>
            <span class="gradient-text">beres urusan patungan.</span>
          </h2>
          <p>Gampang digunakan, bahkan saat kamu sedang makan bersama.</p>
        </div>

        <div class="steps-grid">
          <div class="step-card">
            <span class="step-number">01</span>
            <div class="step-icon">♙</div>
            <h3>Masukkan Teman</h3>
            <p>Tambahkan nama semua orang yang ikut patungan.</p>
          </div>

          <div class="step-card">
            <span class="step-number">02</span>
            <div class="step-icon">▤</div>
            <h3>Masukkan Pesanan</h3>
            <p>Input menu manual atau gunakan fitur scan struk.</p>
          </div>

          <div class="step-card">
            <span class="step-number">03</span>
            <div class="step-icon">∑</div>
            <h3>Hitung Tagihan</h3>
            <p>Biaya tambahan dan diskon dihitung secara proporsional.</p>
          </div>

          <div class="step-card">
            <span class="step-number">04</span>
            <div class="step-icon">↗</div>
            <h3>Bagikan Tagihan</h3>
            <p>Salin hasil perhitungan dan kirim ke grup WhatsApp.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="cta-section" id="cta">
      <div class="container">
        <div class="cta-card">
          <div class="cta-decoration"></div>
          <span class="cta-label">WAKTUNYA PATUNGAN TANPA RIBET</span>
          <h2>
            Sudah makan bareng?<br>
            Yuk, bereskan tagihannya!
          </h2>
          <p>
            Nggak perlu login. Nggak perlu debat soal siapa
            bayar berapa. Semua jadi lebih jelas.
          </p>
          <a href="/workspace.html" class="btn btn-white">
            Mulai Patungan Sekarang
          </a>
        </div>
      </div>
    </section>

    <section class="section about-section" id="tentang">
      <div class="container about-content">
        <div>
          <span class="section-label">TENTANG PATUNGIN</span>
          <h2>
            Patungan seharusnya<br>
            <span class="gradient-text">nggak bikin sungkan.</span>
          </h2>
        </div>
        <p>
          PatungIn hadir sebagai solusi praktis 
          untuk memudahkan proses pembagian tagihan
          saat makan bersama maupun melakukan 
          transaksi secara berkelompok. Melalui 
          fitur perhitungan otomatis, pemindaian
          struk, dan pembagian biaya yang transparan,
          PatungIn membantu setiap orang mengetahui 
          jumlah tagihan yang harus dibayarkan sesuai 
          dengan pesanannya masing-masing.
        </p>
   
      
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="container footer-inner">
      <p>Made with love · © 2026 Usmnshddq.</p>
    </div>
  </footer>
`;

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

/* NAVIGATION TO HOME */

document.querySelectorAll('.navbar a[href="/"]').forEach(link => {
  link.addEventListener('click', event => {
    event.preventDefault();

    window.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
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

const activeSections = [
  document.querySelector('#fitur'),
  document.querySelector('#cara-kerja'),
  document.querySelector('#tentang')
].filter(Boolean);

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

  // Saat berada di paling bawah halaman, aktifkan Tentang.
  if (viewportBottom >= documentHeight - 5) {
    setActiveNav('tentang');
    return;
  }

  // Beranda aktif saat masih berada di area hero.
  if (scrollY < 150) {
    setActiveNav('home');
    return;
  }

  // Garis aktivasi berada sedikit di bawah navbar.
  const navbar = document.querySelector('.navbar');
  const activationPoint =
    scrollY + navbar.getBoundingClientRect().height + 25;

  let currentSection = 'home';

  for (const section of activeSections) {
    const sectionTop =
      section.getBoundingClientRect().top + scrollY;

    if (activationPoint >= sectionTop) {
      currentSection = section.id;
    }
  }

  setActiveNav(currentSection);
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

updateActiveNavigation();

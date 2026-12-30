(() => {
  'use strict';
  const widget = document.getElementById('weather');
  if (!widget) return;
  const temperature = document.getElementById('weather-temperature');
  const condition = document.getElementById('weather-condition');
  const icon = document.getElementById('weather-icon');
  const refreshMs = 15 * 60 * 1000;
  const maxReportAgeMs = 2 * 60 * 60 * 1000;
  const cacheKey = 'slack-tide-provincetown-weather-v1';
  const endpoint = new URL('https://api.open-meteo.com/v1/forecast');
  endpoint.search = new URLSearchParams({
    latitude: '42.05295',
    longitude: '-70.1864',
    current: 'temperature_2m,weather_code,is_day',
    temperature_unit: 'fahrenheit',
    timezone: 'America/New_York',
    timeformat: 'unixtime',
    forecast_days: '1',
  }).toString();
  let fetching = false, fetchedAt = 0, timer;

  function describe(code, isDay) {
    if (code === 0) return [isDay ? 'Sunny' : 'Clear', isDay ? 'sun' : 'moon'];
    if (code === 1) return [isDay ? 'Mostly sunny' : 'Mostly clear', isDay ? 'cloud-sun' : 'cloud-moon'];
    if (code === 2) return ['Partly cloudy', isDay ? 'cloud-sun' : 'cloud-moon'];
    if (code === 3) return ['Overcast', 'cloud'];
    if ([45,48].includes(code)) return ['Fog', 'cloud-fog'];
    if ([51,53,55].includes(code)) return ['Drizzle', 'cloud-drizzle'];
    if ([56,57].includes(code)) return ['Freezing drizzle', 'cloud-drizzle'];
    if ([61,63,65].includes(code)) return ['Rain', 'cloud-rain'];
    if ([66,67].includes(code)) return ['Freezing rain', 'cloud-rain'];
    if ([71,73,75,77].includes(code)) return ['Snow', 'cloud-snow'];
    if ([80,81,82].includes(code)) return ['Rain showers', 'cloud-rain'];
    if ([85,86].includes(code)) return ['Snow showers', 'cloud-snow'];
    if ([95,96,99].includes(code)) return ['Thunderstorms', 'cloud-lightning'];
    return ['Conditions unavailable', 'cloud'];
  }

  function validReport(report) {
    return report && Number.isFinite(report.temperature_2m)
      && Number.isInteger(report.weather_code)
      && (report.is_day === 0 || report.is_day === 1)
      && Number.isFinite(report.time)
      && Date.now() - report.time * 1000 < maxReportAgeMs
      && report.time * 1000 - Date.now() < refreshMs;
  }

  function setIcon(name) {
    icon.innerHTML = `<i data-lucide="${name}"></i>`;
    window.lucide?.createIcons();
  }

  function render(report) {
    const [description, iconName] = describe(report.weather_code, report.is_day === 1);
    temperature.textContent = `${Math.round(report.temperature_2m)}\u00b0F`;
    temperature.hidden = false;
    condition.textContent = description;
    const time = new Date(report.time * 1000).toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short',
    });
    const label = `Provincetown: ${temperature.textContent}, ${description}. Report at ${time}. Weather data by Open-Meteo.`;
    widget.setAttribute('aria-label', label);
    widget.setAttribute('aria-busy', 'false');
    widget.title = label;
    setIcon(iconName);
  }

  function unavailable() {
    temperature.hidden = true;
    condition.textContent = 'Weather unavailable';
    widget.setAttribute('aria-busy', 'false');
    widget.setAttribute('aria-label', 'Provincetown weather unavailable');
    widget.title = 'Provincetown weather is unavailable. A new request will be made in 15 minutes.';
    setIcon('cloud-off');
  }

  function cachedReport() {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
      const age = cached ? Date.now() - cached.fetchedAt : Infinity;
      return age >= 0 && age < refreshMs && validReport(cached.report) ? cached : null;
    } catch { return null; }
  }

  function schedule(delay = refreshMs) {
    clearTimeout(timer);
    timer = setTimeout(update, Math.max(1000, delay));
  }

  async function update() {
    if (fetching) return;
    if (document.hidden) { schedule(); return; }
    const cached = cachedReport();
    if (cached) {
      fetchedAt = cached.fetchedAt;
      render(cached.report);
      schedule(refreshMs - (Date.now() - fetchedAt));
      return;
    }
    fetching = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(endpoint, {
        signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('Weather request failed');
      const data = await response.json();
      if (data.current_units?.temperature_2m !== '\u00b0F' || !validReport(data.current)) {
        throw new Error('Invalid weather report');
      }
      fetchedAt = Date.now();
      render(data.current);
      try { localStorage.setItem(cacheKey, JSON.stringify({report: data.current, fetchedAt})); } catch {}
    } catch {
      unavailable();
    } finally {
      clearTimeout(timeout);
      fetching = false;
      schedule();
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - fetchedAt >= refreshMs) update();
  });
  window.addEventListener('online', () => {
    if (Date.now() - fetchedAt >= refreshMs) update();
  });
  update();
})();

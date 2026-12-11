// Library-wide scheduling summaries, rendered only from the backend snapshot.
import { locale, t } from './i18n.js';
const states = ['new', 'learning', 'review', 'relearning'];
const svgNamespace = 'http://www.w3.org/2000/svg';
const count = value => Number.isFinite(value) && value > 0 ? value : 0;
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function svgElement(tag, attributes = {}, text) {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}
function dateLabels(day) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
  if (!parts) return { weekday: '', date: day || '', full: day || '' };
  // Day keys are civil dates, not UTC timestamps. Local noon also avoids DST gaps.
  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), 12);
  return {
    weekday: date.toLocaleDateString(locale(), { weekday: 'short' }),
    date: date.toLocaleDateString(locale(), { month: 'short', day: 'numeric' }),
    full: date.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' }),
  };
}

export function mountDashboard({ container, signal }) {
  const root = element('section', 'fc-dashboard');
  const heading = element('h2', 'fc-dashboard-heading');
  const loading = element('p', 'fc-muted'); loading.setAttribute('role', 'status');
  const stateTitle = element('h3', '');
  const stateBar = element('div', 'fc-state-bar'); stateBar.setAttribute('aria-hidden', 'true');
  const legend = element('ul', 'fc-state-legend');
  const stateCaption = element('p', 'fc-chart-caption');
  const charts = element('div', 'fc-chart-grid');
  root.append(heading, loading, stateTitle, stateBar, legend, stateCaption, charts);
  const stateNodes = states.map(key => {
    const segment = element('span', 'fc-state-segment'); segment.dataset.state = key; stateBar.append(segment);
    const item = element('li'); item.dataset.state = key;
    const name = element('span', ''), value = element('strong', '', '0');
    item.append(name, document.createTextNode(' '), value); legend.append(item);
    return { key, name, segment, value };
  });
  function chart(kind) {
    const figure = element('figure', 'fc-chart'), chartTitle = element('h3', '');
    figure.dataset.chart = kind;
    const scroll = element('div', 'fc-chart-scroll');
    const svg = svgElement('svg', { class: 'fc-chart-svg', role: 'img', width: '100%', preserveAspectRatio: 'xMidYMid meet' });
    const caption = element('figcaption', 'fc-chart-caption');
    scroll.append(svg); figure.append(chartTitle, scroll, caption); charts.append(figure);
    return { kind, chartTitle, caption, svg };
  }
  const due = chart('due');
  const activity = chart('activity');
  const chartText = { due: () => [t().scheduledDue, t().scheduledDueCaption], activity: () => [t().scheduledReviews, t().scheduledReviewsCaption] };
  let disposed = false, last;
  function label() {
    root.setAttribute('aria-label', t().spacedRepetition);
    heading.textContent = t().spacedRepetition;
    loading.textContent = t().loadingStatistics;
    stateTitle.textContent = t().currentStates;
    stateCaption.textContent = t().statesCaption;
    for (const node of stateNodes) node.name.textContent = t().states[node.key];
    for (const item of [due, activity]) [item.chartTitle.textContent, item.caption.textContent] = chartText[item.kind]();
  }
  function renderChart(chart, values, kind, width) {
    const rows = Array.isArray(values) ? values : [];
    const step = width / Math.max(rows.length, 1), baseline = 130;
    const maximum = Math.max(1, ...rows.map(row => count(row.count)));
    chart.svg.replaceChildren(); chart.svg.setAttribute('viewBox', `0 0 ${width} 184`);
    const descriptions = [];
    for (const [index, row] of rows.entries()) {
      const labels = dateLabels(row.day);
      // Bucket from position, text from the language: never compare translated labels.
      const bucket = kind === 'activity' ? 'activity' : row.day === null ? 'overdue' : index === 1 ? 'today' : 'future';
      const special = kind === 'due' && row.day === null ? t().overdue : (kind === 'due' && index === 1) || (kind === 'activity' && index === rows.length - 1) ? t().today : '';
      const label = special || (kind === 'due' ? labels.weekday : labels.date);
      const detail = special || labels.full, value = count(row.count);
      descriptions.push(t().labelValue(detail, value));
      const group = svgElement('g', { 'data-day': row.day ?? 'overdue' });
      const x = step * (index + .5), height = Math.max(1, value / maximum * 104);
      // Palette hooks belong to bars, never their groups or foreground labels.
      group.append(svgElement('rect', { class: 'fc-chart-bar', 'data-bucket': bucket, x: x - step * .3, y: baseline - height, width: step * .6, height, fill: 'currentColor', opacity: '.6', rx: 2 }));
      group.append(svgElement('text', { class: 'fc-chart-count', x, y: baseline - height - 6, 'text-anchor': 'middle', 'font-size': 12, fill: 'currentColor' }, String(value)));
      const dateText = svgElement('text', { class: 'fc-chart-label', x, y: 151, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' });
      dateText.append(svgElement('tspan', { x }, label));
      if (kind === 'due' && !special) dateText.append(svgElement('tspan', { class: 'fc-chart-date', x, dy: 15 }, labels.date));
      group.append(dateText); chart.svg.append(group);
    }
    chart.svg.setAttribute('aria-label', t().chartDescription(chart.chartTitle.textContent, descriptions));
  }
  function update(statistics) {
    if (disposed || signal.aborted) return;
    last = statistics;
    loading.hidden = statistics != null;
    const total = states.reduce((sum, key) => sum + count(statistics?.states?.[key]), 0);
    for (const node of stateNodes) {
      const value = count(statistics?.states?.[node.key]);
      node.value.textContent = String(value); node.segment.style.width = `${total ? value / total * 100 : 0}%`;
      node.segment.title = t().labelValue(t().states[node.key], value);
    }
    // Equal-width cards must share SVG proportions so baselines and captions align.
    const width = Math.max(320, Array.isArray(statistics?.due) ? statistics.due.length * 64 : 0, Array.isArray(statistics?.activity) ? statistics.activity.length * 48 : 0);
    renderChart(due, statistics?.due, 'due', width); renderChart(activity, statistics?.activity, 'activity', width);
  }
  /** Re-render all text in the current language from the last statistics. */
  function relabel() { if (disposed || signal.aborted) return; label(); update(last); }
  function dispose() {
    if (disposed) return;
    disposed = true; signal.removeEventListener('abort', dispose); root.remove();
  }
  label();
  if (signal.aborted) dispose();
  else { container.append(root); signal.addEventListener('abort', dispose, { once: true }); update(); }
  return { update, relabel, dispose };
}

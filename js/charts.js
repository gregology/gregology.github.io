// Draws line charts from the markdown tables in a page, with Chart.js (loaded by _includes/head.html
// on pages with `chart: true`). DECISIONS.md says why a chart's data is a table in the post.
//
// A table becomes a chart when kramdown gives it data-chart, from an attribute line under it:
//
//   | Year | Sessions | Middle of night sessions |
//   |---|---|---|
//   | 2008 | 376 | 34 |
//   {: data-chart="line" data-y-min="0"}
//
// The first column is the x-axis: years (drawn at the middle of the year), dates (2019-12-04), or
// anything else as labels. Each other column is a line. An empty cell is a gap the line joins over.
//
//   data-columns="A, B"       only these columns are lines
//   data-y-min, data-y-max    the y-axis shows at least this range
//   data-y-label              the y-axis title
//   data-overlay="#a #b"      tables of labelled spans drawn behind the lines, below
//
// A chart of a table that is charted or shown elsewhere is an empty element with data-from and the
// same attributes: <figure data-chart="line" data-from="#five-eyes" data-columns="United States"></figure>
//
// An overlay table has a label in its first column and a span in its last two columns, from and to.
// Dates shade a stretch of time, and an empty "to" runs to today. Numbers are bands of the y-axis,
// with a line where two meet. A column between them, such as a party, picks the colour, which
// data-colors="Republican: #e9141d, Democratic: #0015bc" on the overlay table sets.
//
// Each table a chart uses is folded into a "Data" section where it is, so without JavaScript the
// page shows the tables, and with it they are still there to check.
(function () {
  'use strict';

  if (!window.Chart) return;

  // Lines take these in order. Overlay groups without a data-colors entry do too.
  var PALETTE = ['#247ba0', '#f25f5c', '#ffe066', '#70c1b3', '#3c1642'];
  var BOUNDARY = 'rgba(0, 0, 0, 0.3)';
  var LABEL_OFFSET = 12;
  var LABEL_PADDING = 4;
  var LABEL_ROW = 24;

  function list(text, separator) {
    return (text || '').split(separator).map(function (part) { return part.trim(); }).filter(Boolean);
  }

  function readTable(table) {
    function texts(row) {
      return Array.prototype.map.call(row.cells, function (cell) { return cell.textContent.trim(); });
    }
    return { headers: texts(table.tHead.rows[0]), rows: Array.prototype.map.call(table.tBodies[0].rows, texts) };
  }

  // A year on its own is drawn at the middle of that year
  function parseDate(text) {
    var match = /^(\d{4})(?:-(\d{2})-(\d{2}))?$/.exec(text);
    if (!match) return null;
    return match[2] ? new Date(+match[1], match[2] - 1, +match[3]) : new Date(+match[1], 6, 1);
  }

  function parseNumber(text) {
    return text === '' ? null : Number(text.replace(/,/g, ''));
  }

  function parseColors(text) {
    var colors = {};
    list(text, ',').forEach(function (pair) {
      var at = pair.lastIndexOf(':');
      colors[pair.slice(0, at).trim()] = pair.slice(at + 1).trim();
    });
    return colors;
  }

  function tint(hex, alpha) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + alpha + ')';
  }

  function find(selector, chart) {
    var found = document.querySelector(selector);
    if (!found || found.tagName !== 'TABLE') console.warn('charts.js: no table ' + selector + ' for', chart);
    return found && found.tagName === 'TABLE' ? found : null;
  }

  // An overlay table's rows as { label, color, from, to }
  function readOverlay(table) {
    var data = readTable(table);
    var colors = parseColors(table.dataset.colors);
    var groups = [];
    return data.rows.map(function (row) {
      var last = row.length - 1;
      var group = row.length > 3 ? row[1] : row[0];
      if (groups.indexOf(group) < 0) groups.push(group);
      return {
        label: row[0],
        color: colors[group] || PALETTE[groups.indexOf(group) % PALETTE.length],
        from: row[last - 1],
        to: row[last]
      };
    });
  }

  // A transparent line that only carries a label
  function label(axis, value, span, position, yAdjust) {
    return {
      type: 'line', scaleID: axis, value: value, borderWidth: 0, borderColor: 'rgba(0, 0, 0, 0)',
      adjustScaleRange: false, drawTime: 'afterDatasetsDraw',
      label: {
        display: true, content: span.label, position: position, yAdjust: yAdjust || 0,
        backgroundColor: span.color, font: { size: 11 }, padding: LABEL_PADDING
      }
    };
  }

  // Which row each of the labels at the top goes in: the first row where it doesn't overlap the
  // label before it. Worked out again each time the chart is drawn, as its width can change.
  function labelRows(chart, labels) {
    var context = chart.ctx;
    var rowEnds = [];
    context.save();
    context.font = 'bold 11px ' + window.Chart.defaults.font.family;
    var rows = labels.map(function (label) {
      var half = context.measureText(label.content).width / 2 + LABEL_PADDING + 2;
      // Chart.js moves a label that would stick out of the chart back inside it
      var area = chart.chartArea;
      var centre = Math.min(Math.max(chart.scales.x.getPixelForValue(label.value), area.left + half), area.right - half);
      var row = 0;
      while (rowEnds[row] !== undefined && rowEnds[row] > centre - half) row++;
      rowEnds[row] = centre + half;
      return row;
    });
    context.restore();
    return rows;
  }

  // Shaded stretches of time, labelled at the top, cut to the chart's x range
  function timeSpans(spans, xMin, xMax) {
    var annotations = [];
    var labels = [];
    spans.forEach(function (span) {
      var from = Math.max(span.from, xMin);
      var to = Math.min(span.to, xMax);
      if (from >= to) return;
      annotations.push({
        type: 'box', xMin: from, xMax: to, borderWidth: 0, backgroundColor: tint(span.color, 0.3),
        adjustScaleRange: false, drawTime: 'beforeDatasetsDraw'
      });
      var top = label('x', (from + to) / 2, span, 'start');
      var index = labels.length;
      labels.push({ content: span.label, value: top.value });
      top.label.yAdjust = function (context) { return labelRows(context.chart, labels)[index] * LABEL_ROW; };
      annotations.push(top);
    });
    return annotations;
  }

  // Bands of the y-axis: a line where two meet, and each band's label inside it, beside an edge
  // the chart shows. lo and hi are the least the y-axis will show.
  function valueBands(spans, lo, hi) {
    var annotations = [];
    var edges = [];
    spans.forEach(function (span) {
      var from = Math.min(span.from, span.to);
      var to = Math.max(span.from, span.to);
      [from, to].forEach(function (edge) {
        if (edge > lo && edge < hi && edges.indexOf(edge) < 0) edges.push(edge);
      });
      if (from >= hi || to <= lo) return;
      if (from > lo) annotations.push(label('y', from, span, 'start', -LABEL_OFFSET));
      else if (to < hi) annotations.push(label('y', to, span, 'start', LABEL_OFFSET));
      else annotations.push(label('y', (lo + hi) / 2, span, 'start'));
    });
    edges.forEach(function (edge) {
      annotations.push({
        type: 'line', scaleID: 'y', value: edge, borderColor: BOUNDARY, borderWidth: 2,
        adjustScaleRange: false, drawTime: 'afterDatasetsDraw'
      });
    });
    return annotations;
  }

  function fold(table) {
    if (table.closest('details.chart-data')) return;
    var details = document.createElement('details');
    var summary = document.createElement('summary');
    details.className = 'chart-data';
    summary.textContent = 'Data: ' + readTable(table).headers.join(', ');
    table.parentNode.insertBefore(details, table);
    details.appendChild(summary);
    details.appendChild(table);
  }

  function draw(element) {
    var spec = element.dataset;
    var table = element.tagName === 'TABLE' ? element : find(spec.from, element);
    if (!table) return;

    var data = readTable(table);
    var columns = spec.columns ? list(spec.columns, ',') : data.headers.slice(1);
    var xs = data.rows.map(function (row) { return parseDate(row[0]); });
    var timeAxis = xs.every(Boolean);
    var years = data.rows.every(function (row) { return /^\d{4}$/.test(row[0]); });
    var values = [];

    var datasets = columns.map(function (name, i) {
      var column = data.headers.indexOf(name);
      if (column < 1) console.warn('charts.js: no column "' + name + '" in', table);
      var color = PALETTE[i % PALETTE.length];
      return {
        label: name,
        data: data.rows.map(function (row, j) {
          var y = column < 1 ? null : parseNumber(row[column]);
          if (y !== null) values.push(y);
          return timeAxis ? { x: xs[j].getTime(), y: y } : y;
        }),
        borderColor: color, backgroundColor: color, borderWidth: 3,
        pointRadius: 0, tension: 0.4, spanGaps: true
      };
    });

    var overlays = list(spec.overlay, /\s+/).map(function (selector) { return find(selector, element); }).filter(Boolean);
    var spans = [];
    overlays.forEach(function (overlay) { spans = spans.concat(readOverlay(overlay)); });

    var now = Date.now();
    var times = xs.filter(Boolean).map(function (date) { return date.getTime(); });
    var xMin = Math.min.apply(null, times);
    var xMax = Math.max.apply(null, times);
    var timeSpanList = [];
    var bandList = [];
    spans.forEach(function (span) {
      var from = parseDate(span.from);
      if (from) {
        var to = span.to ? parseDate(span.to) : null;
        timeSpanList.push({ label: span.label, color: span.color, from: from.getTime(), to: to ? to.getTime() : now });
        // Something still going on when the data ends stretches the chart to today
        if (!to && from.getTime() < now) xMax = Math.max(xMax, now);
      } else {
        bandList.push({ label: span.label, color: span.color, from: parseNumber(span.from), to: parseNumber(span.to) });
      }
    });

    var yMin = spec.yMin === undefined ? undefined : Number(spec.yMin);
    var yMax = spec.yMax === undefined ? undefined : Number(spec.yMax);
    var lo = Math.min.apply(null, values.concat(yMin === undefined ? [] : [yMin]));
    var hi = Math.max.apply(null, values.concat(yMax === undefined ? [] : [yMax]));

    var annotations = (timeAxis ? timeSpans(timeSpanList, xMin, xMax) : []).concat(valueBands(bandList, lo, hi));

    var figure = element;
    if (element.tagName === 'TABLE') {
      // Above the table, or above its Data section if another chart has folded it already
      var place = element.closest('details.chart-data') || element;
      figure = document.createElement('figure');
      place.parentNode.insertBefore(figure, place);
    }
    figure.classList.add('chart');
    var canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Line chart of ' + columns.join(', ') + ' by ' + data.headers[0] + '. The data is in ' +
      (element === table ? 'the table below it.' : 'a table further down the page.'));
    figure.appendChild(canvas);

    new window.Chart(canvas, {
      type: 'line',
      data: timeAxis ? { datasets: datasets } : { labels: data.rows.map(function (row) { return row[0]; }), datasets: datasets },
      options: {
        // The figure's CSS sets the shape, taller on a phone
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: datasets.length > 1 },
          annotation: { annotations: annotations }
        },
        scales: {
          x: timeAxis ? { type: 'time', min: xMin, max: xMax, time: { unit: 'year', tooltipFormat: years ? 'yyyy' : 'd MMM yyyy' } } : {},
          y: { suggestedMin: yMin, suggestedMax: yMax, title: { display: !!spec.yLabel, text: spec.yLabel } }
        }
      }
    });

    fold(table);
    overlays.forEach(fold);
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-chart]'), draw);
})();

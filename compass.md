---
title: Political Compass
layout: page
comments: True
chart: True
licence: Creative Commons
description: "I take the Political Compass test every six months and chart the results. So far I'm drifting left."
search_terms: [politics, political views, ideology, libertarian, left wing, quiz]
---

Every 6 months I take the [Political Compass test](https://www.politicalcompass.org/test) to see how my beliefs drift over time. Here are the results so far.

### Economic

<canvas id="economicChart" width="400" height="150"></canvas>

### Social

<canvas id="socialChart" width="400" height="150"></canvas>

<script>
var economicChartData = {
    datasets: [
      {
        fill: false,
        data: [
          {
            x: new Date(2019, 11, 4),
            y: -5.25
          }, {
            x: new Date(2020, 6, 1),
            y: -6.38
          }, {
            x: new Date(2021, 1, 4),
            y: -7.38
          }, {
            x: new Date(2021, 7, 1),
            y: -5.13
          }, {
            x: new Date(2022, 1, 2),
            y: -5.75
          }, {
            x: new Date(2022, 7, 19),
            y: -7.25
          }, {
            x: new Date(2023, 1, 2),
            y: -6.88
          }, {
            x: new Date(2023, 7, 19),
            y: -5.5
          }, {
            x: new Date(2024, 6, 17),
            y: -5.63
          }, {
            x: new Date(2025, 1, 1),
            y: -5.13
          }
        ],
        borderColor: '#70c1b3',
        backgroundColor: '#70c1b3',
        borderWidth: 3
      }
    ]
  }
  var ctx2 = document.getElementById("economicChart").getContext("2d");
  var economicChart = new Chart(ctx2, {
    type: 'line',
    data: economicChartData,
    options: {
      elements: {
        point: { radius: 0 },
        line: { tension: 0.4 }
      },
      plugins: {
        legend: { display: false },
        annotation: {
          annotations: [
          {
            drawTime: "afterDatasetsDraw",
            type: "line",
            scaleID: "x",
            value: new Date(2021, 8, 1),
            borderColor: "rgba(0,0,0,0)",
            borderWidth: 0,
            label: {
              backgroundColor: "#247ba0",
              content: "Right",
              display: true,
              position: "start"
            },
          },
          {
            drawTime: "afterDatasetsDraw",
            type: "line",
            scaleID: "x",
            value: new Date(2021, 8, 1),
            borderColor: "rgba(0,0,0,0)",
            borderWidth: 0,
            label: {
              backgroundColor: "#f25f5c",
              content: "Left",
              display: true,
              position: "end"
            },
          }
        ]
        }
      },
      scales: {
        x: { type: 'time', time: { unit: 'year' } },
        y: {
          suggestedMin: -10,
          suggestedMax: 10,
          // A darker line at 0, the middle of the compass
          grid: { color: function (c) { return c.tick.value === 0 ? 'rgba(0, 0, 0, 0.25)' : 'rgba(0, 0, 0, 0.1)'; } }
        }
      }
    }
  });
</script>


<script>
var socialChartData = {
    datasets: [
      {
        fill: false,
        data: [
          {
            x: new Date(2019, 11, 4),
            y: -7.28
          }, {
            x: new Date(2020, 6, 1),
            y: -6.05
          }, {
            x: new Date(2021, 1, 4),
            y: -6.51
          }, {
            x: new Date(2021, 7, 1),
            y: -5.33
          }, {
            x: new Date(2022, 1, 2),
            y: -5.79
          }, {
            x: new Date(2022, 7, 19),
            y: -6.36
          }, {
            x: new Date(2023, 1, 2),
            y: -6.92
          }, {
            x: new Date(2023, 7, 19),
            y: -7.18
          }, {
            x: new Date(2024, 6, 17),
            y: -6.1
          }, {
            x: new Date(2025, 1, 1),
            y: -6.1
          }
        ],
        borderColor: '#70c1b3',
        backgroundColor: '#70c1b3',
        borderWidth: 3
      }
    ]
  }
  var ctx2 = document.getElementById("socialChart").getContext("2d");
  var socialChart = new Chart(ctx2, {
    type: 'line',
    data: socialChartData,
    options: {
      elements: {
        point: { radius: 0 },
        line: { tension: 0.4 }
      },
      plugins: {
        legend: { display: false },
        annotation: {
          annotations: [
          {
            drawTime: "afterDatasetsDraw",
            type: "line",
            scaleID: "x",
            value: new Date(2021, 8, 1),
            borderColor: "rgba(0,0,0,0)",
            borderWidth: 0,
            label: {
              backgroundColor: "#247ba0",
              content: "Authoritarian",
              display: true,
              position: "start"
            },
          },
          {
            drawTime: "afterDatasetsDraw",
            type: "line",
            scaleID: "x",
            value: new Date(2021, 8, 1),
            borderColor: "rgba(0,0,0,0)",
            borderWidth: 0,
            label: {
              backgroundColor: "#f25f5c",
              content: "Libertarian",
              display: true,
              position: "end"
            },
          }
        ]
        }
      },
      scales: {
        x: { type: 'time', time: { unit: 'year' } },
        y: {
          suggestedMin: -10,
          suggestedMax: 10,
          // A darker line at 0, the middle of the compass
          grid: { color: function (c) { return c.tick.value === 0 ? 'rgba(0, 0, 0, 0.25)' : 'rgba(0, 0, 0, 0.1)'; } }
        }
      }
    }
  });
</script>

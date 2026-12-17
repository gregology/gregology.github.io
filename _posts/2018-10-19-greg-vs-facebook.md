---
title: "Greg vs Facebook"
description: "I charted my Facebook usage from 2008 to 2017. Sessions kept climbing, and so did middle-of-the-night activity. Facebook's winning."
author: Greg
layout: post
permalink: /2018/10/greg-vs-facebook/
date: 2018-10-19 16:09:54 -0400
comments: True
chart: True
licence: Creative Commons
categories:
  - personal
tags:
  - quantified self
  - privacy
search_terms: [social media, social network, screen time, addiction, chart, graph, line chart, google charts, data visualization, data visualisation, personal data, habits, trends, meta, fb, statistics, self tracking, personal analytics, digital wellbeing, late night, versus, usage stats]
---

<canvas id="facebookChart" width="400" height="250"></canvas>

<script>
  new Chart(document.getElementById('facebookChart'), {
    type: 'line',
    data: {
      labels: ['2008', '2009', '2010', '2011', '2012', '2013', '2014', '2015', '2016', '2017'],
      datasets: [{
        label: 'Sessions',
        data: [376, 517, 424, 379, 1043, 1631, 1587, 1790, 1795, 1931],
        borderColor: '#3366cc',
        backgroundColor: '#3366cc',
        borderWidth: 2
      }, {
        label: 'Middle of night sessions',
        data: [34, 36, 17, 21, 50, 127, 110, 189, 205, 316],
        borderColor: '#dc3912',
        backgroundColor: '#dc3912',
        borderWidth: 2
      }]
    },
    options: {
      elements: {
        point: { radius: 0 },
        line: { tension: 0.4 }
      },
      plugins: {
        title: { display: true, text: "Greg's Facebook Usage" },
        legend: { position: 'bottom' }
      },
      scales: {
        y: { beginAtZero: true }
      }
    }
  });
</script>

Facebook's winning :(

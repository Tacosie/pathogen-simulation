// ═══════════════════════════════════════════
// PATHOGEN — Virus Spread Simulation Engine
// ═══════════════════════════════════════════

(function () {
    'use strict';

    // ── DOM References ──
    const simCanvas = document.getElementById('sim-canvas');
    const simCtx = simCanvas.getContext('2d');
    const chartCanvas = document.getElementById('chart-canvas');
    const chartCtx = chartCanvas.getContext('2d');
    const overlay = document.getElementById('canvas-overlay');
    const statusIndicator = document.getElementById('status-indicator');
    const dayCounter = document.getElementById('day-counter');
    const logEntries = document.getElementById('log-entries');

    // Stat elements
    const nums = {
        susceptible: document.getElementById('num-susceptible'),
        infected: document.getElementById('num-infected'),
        recovered: document.getElementById('num-recovered'),
        deceased: document.getElementById('num-deceased'),
        vaccinated: document.getElementById('num-vaccinated'),
    };
    const bars = {
        susceptible: document.getElementById('bar-susceptible'),
        infected: document.getElementById('bar-infected'),
        recovered: document.getElementById('bar-recovered'),
        deceased: document.getElementById('bar-deceased'),
        vaccinated: document.getElementById('bar-vaccinated'),
    };

    // ── State ──
    const STATE = { SUSCEPTIBLE: 0, INFECTED: 1, RECOVERED: 2, DECEASED: 3, VACCINATED: 4 };
    const COLORS = {
        [STATE.SUSCEPTIBLE]: { r: 59, g: 130, b: 246 },
        [STATE.INFECTED]: { r: 239, g: 68, b: 68 },
        [STATE.RECOVERED]: { r: 16, g: 185, b: 129 },
        [STATE.DECEASED]: { r: 107, g: 114, b: 128 },
        [STATE.VACCINATED]: { r: 168, g: 85, b: 247 },
    };

    let people = [];
    let ripples = [];
    let chartData = [];
    let running = false, paused = false;
    let animId = null;
    let tick = 0;
    let speed = 0.5;
    let peakInfected = 0;
    let totalInfections = 0;

    // ── Params ──
    function getParams() {
        return {
            population: +document.getElementById('param-population').value,
            initialInfected: +document.getElementById('param-initial-infected').value,
            infectionRadius: +document.getElementById('param-infection-radius').value,
            infectionRate: +document.getElementById('param-infection-rate').value / 100,
            recoveryTime: +document.getElementById('param-recovery-time').value,
            mortality: +document.getElementById('param-mortality').value / 100,
            socialDistance: +document.getElementById('param-social-distance').value / 100,
            vaccination: +document.getElementById('param-vaccination').value / 100,
            quarantine: +document.getElementById('param-quarantine').value / 100,
        };
    }

    // ── Slider value display ──
    const sliders = [
        ['param-population', 'val-population', v => v],
        ['param-initial-infected', 'val-initial-infected', v => v],
        ['param-infection-radius', 'val-infection-radius', v => v],
        ['param-infection-rate', 'val-infection-rate', v => v + '%'],
        ['param-recovery-time', 'val-recovery-time', v => v],
        ['param-mortality', 'val-mortality', v => v + '%'],
        ['param-social-distance', 'val-social-distance', v => v + '%'],
        ['param-vaccination', 'val-vaccination', v => v + '%'],
        ['param-quarantine', 'val-quarantine', v => v + '%'],
    ];

    sliders.forEach(([id, valId, fmt]) => {
        const el = document.getElementById(id);
        const valEl = document.getElementById(valId);
        el.addEventListener('input', () => { valEl.textContent = fmt(el.value); });
    });

    // ── Canvas Resize ──
    function resizeCanvases() {
        const simWrap = simCanvas.parentElement;
        simCanvas.width = simWrap.clientWidth;
        simCanvas.height = simWrap.clientHeight;

        const chartWrap = chartCanvas.parentElement;
        chartCanvas.width = chartWrap.clientWidth;
        chartCanvas.height = chartWrap.clientHeight - 30;
    }
    window.addEventListener('resize', resizeCanvases);
    resizeCanvases();

    // ── Person Class ──
    class Person {
        constructor(x, y, state) {
            this.x = x;
            this.y = y;
            this.state = state;
            this.vx = (Math.random() - 0.5) * 1.5;
            this.vy = (Math.random() - 0.5) * 1.5;
            this.infectedTime = state === STATE.INFECTED ? 0 : -1;
            this.radius = 4;
            this.quarantined = false;
        }

        update(params, w, h) {
            if (this.state === STATE.DECEASED) return;

            // Quarantine behavior
            if (this.quarantined) {
                this.vx *= 0.9;
                this.vy *= 0.9;
            }

            // Social distancing - reduce speed
            const sdFactor = 1 - params.socialDistance * 0.7;

            this.x += this.vx * speed * sdFactor;
            this.y += this.vy * speed * sdFactor;

            // Random direction changes
            if (Math.random() < 0.02) {
                this.vx += (Math.random() - 0.5) * 0.8;
                this.vy += (Math.random() - 0.5) * 0.8;
            }

            // Speed limit
            const maxSpd = this.quarantined ? 0.3 : 1.5;
            const spd = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
            if (spd > maxSpd) {
                this.vx = (this.vx / spd) * maxSpd;
                this.vy = (this.vy / spd) * maxSpd;
            }

            // Bounce off walls
            const pad = 8;
            if (this.x < pad) { this.x = pad; this.vx = Math.abs(this.vx); }
            if (this.x > w - pad) { this.x = w - pad; this.vx = -Math.abs(this.vx); }
            if (this.y < pad) { this.y = pad; this.vy = Math.abs(this.vy); }
            if (this.y > h - pad) { this.y = h - pad; this.vy = -Math.abs(this.vy); }

            // Infection timer
            if (this.state === STATE.INFECTED) {
                this.infectedTime += speed;
                if (this.infectedTime >= params.recoveryTime) {
                    if (Math.random() < params.mortality) {
                        this.state = STATE.DECEASED;
                    } else {
                        this.state = STATE.RECOVERED;
                    }
                }

                // Quarantine chance
                if (!this.quarantined && params.quarantine > 0 && this.infectedTime > 30) {
                    if (Math.random() < params.quarantine * 0.005) {
                        this.quarantined = true;
                    }
                }
            }
        }
    }

    // ── Initialize Simulation ──
    function initSimulation() {
        const p = getParams();
        const w = simCanvas.width, h = simCanvas.height;
        people = [];
        ripples = [];
        chartData = [];
        tick = 0;
        peakInfected = 0;
        totalInfections = p.initialInfected;

        const vacCount = Math.floor(p.population * p.vaccination);
        const susCount = p.population - p.initialInfected - vacCount;

        for (let i = 0; i < p.population; i++) {
            const x = Math.random() * (w - 40) + 20;
            const y = Math.random() * (h - 40) + 20;
            let state;
            if (i < p.initialInfected) state = STATE.INFECTED;
            else if (i < p.initialInfected + vacCount) state = STATE.VACCINATED;
            else state = STATE.SUSCEPTIBLE;
            people.push(new Person(x, y, state));
        }

        // Shuffle so infected aren't all at start
        for (let i = people.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [people[i], people[j]] = [people[j], people[i]];
        }
    }

    // ── Infection Logic ──
    function processInfections(params) {
        const infected = people.filter(p => p.state === STATE.INFECTED && !p.quarantined);
        const susceptible = people.filter(p => p.state === STATE.SUSCEPTIBLE);

        for (const inf of infected) {
            for (const sus of susceptible) {
                const dx = inf.x - sus.x;
                const dy = inf.y - sus.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < params.infectionRadius) {
                    const chance = params.infectionRate * (1 - dist / params.infectionRadius);
                    if (Math.random() < chance * 0.05 * speed) {
                        sus.state = STATE.INFECTED;
                        sus.infectedTime = 0;
                        totalInfections++;
                        ripples.push({ x: sus.x, y: sus.y, r: 0, maxR: params.infectionRadius, alpha: 1 });
                    }
                }
            }
        }
    }

    // ── Count States ──
    function countStates() {
        const c = { susceptible: 0, infected: 0, recovered: 0, deceased: 0, vaccinated: 0 };
        for (const p of people) {
            if (p.state === STATE.SUSCEPTIBLE) c.susceptible++;
            else if (p.state === STATE.INFECTED) c.infected++;
            else if (p.state === STATE.RECOVERED) c.recovered++;
            else if (p.state === STATE.DECEASED) c.deceased++;
            else if (p.state === STATE.VACCINATED) c.vaccinated++;
        }
        return c;
    }

    // ── Update UI Stats ──
    function updateStats(counts) {
        const total = people.length;
        for (const key of Object.keys(counts)) {
            nums[key].textContent = counts[key];
            bars[key].style.width = (counts[key] / total * 100) + '%';
        }

        if (counts.infected > peakInfected) peakInfected = counts.infected;
        document.getElementById('metric-peak').textContent = peakInfected;

        // Estimate R0
        const sRatio = (counts.susceptible + counts.vaccinated * 0.1) / total;
        const params = getParams();
        const r0 = (params.infectionRate * params.infectionRadius * sRatio * 2 / (1 + params.socialDistance)).toFixed(2);
        document.getElementById('metric-r0').textContent = r0;

        const day = Math.floor(tick / 60);
        dayCounter.textContent = 'DAY ' + day;
    }

    // ── Draw Simulation ──
    function drawSim() {
        const w = simCanvas.width, h = simCanvas.height;
        simCtx.clearRect(0, 0, w, h);

        // Background grid
        simCtx.strokeStyle = 'rgba(100,140,255,0.03)';
        simCtx.lineWidth = 1;
        for (let x = 0; x < w; x += 40) {
            simCtx.beginPath(); simCtx.moveTo(x, 0); simCtx.lineTo(x, h); simCtx.stroke();
        }
        for (let y = 0; y < h; y += 40) {
            simCtx.beginPath(); simCtx.moveTo(0, y); simCtx.lineTo(w, y); simCtx.stroke();
        }

        // Ripples
        for (let i = ripples.length - 1; i >= 0; i--) {
            const rip = ripples[i];
            rip.r += 2;
            rip.alpha -= 0.03;
            if (rip.alpha <= 0) { ripples.splice(i, 1); continue; }
            simCtx.beginPath();
            simCtx.arc(rip.x, rip.y, rip.r, 0, Math.PI * 2);
            simCtx.strokeStyle = `rgba(239,68,68,${rip.alpha * 0.5})`;
            simCtx.lineWidth = 2;
            simCtx.stroke();
        }

        // Infection radius glow (subtle)
        const params = getParams();
        for (const p of people) {
            if (p.state === STATE.INFECTED && !p.quarantined) {
                const grad = simCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, params.infectionRadius);
                grad.addColorStop(0, 'rgba(239,68,68,0.06)');
                grad.addColorStop(1, 'rgba(239,68,68,0)');
                simCtx.fillStyle = grad;
                simCtx.beginPath();
                simCtx.arc(p.x, p.y, params.infectionRadius, 0, Math.PI * 2);
                simCtx.fill();
            }
        }

        // Draw people - deceased first, then others on top
        const sortedPeople = [...people].sort((a, b) => {
            if (a.state === STATE.DECEASED && b.state !== STATE.DECEASED) return -1;
            if (b.state === STATE.DECEASED && a.state !== STATE.DECEASED) return 1;
            return 0;
        });

        for (const p of sortedPeople) {
            const c = COLORS[p.state];
            const alpha = p.state === STATE.DECEASED ? 0.4 : 1;

            // Glow
            if (p.state !== STATE.DECEASED) {
                simCtx.beginPath();
                simCtx.arc(p.x, p.y, p.radius + 4, 0, Math.PI * 2);
                simCtx.fillStyle = `rgba(${c.r},${c.g},${c.b},0.15)`;
                simCtx.fill();
            }

            // Body
            simCtx.beginPath();
            simCtx.arc(p.x, p.y, p.state === STATE.DECEASED ? 3 : p.radius, 0, Math.PI * 2);
            simCtx.fillStyle = `rgba(${c.r},${c.g},${c.b},${alpha})`;
            simCtx.fill();

            // Quarantine ring
            if (p.quarantined && p.state === STATE.INFECTED) {
                simCtx.beginPath();
                simCtx.arc(p.x, p.y, p.radius + 7, 0, Math.PI * 2);
                simCtx.strokeStyle = 'rgba(245,158,11,0.6)';
                simCtx.lineWidth = 1.5;
                simCtx.setLineDash([3, 3]);
                simCtx.stroke();
                simCtx.setLineDash([]);
            }

            // Infected pulse
            if (p.state === STATE.INFECTED) {
                const pulse = 0.5 + Math.sin(tick * 0.05 + p.x) * 0.5;
                simCtx.beginPath();
                simCtx.arc(p.x, p.y, p.radius + 2 + pulse * 3, 0, Math.PI * 2);
                simCtx.strokeStyle = `rgba(239,68,68,${0.2 + pulse * 0.15})`;
                simCtx.lineWidth = 1;
                simCtx.stroke();
            }
        }
    }

    // ── Draw Chart ──
    function drawChart() {
        const w = chartCanvas.width, h = chartCanvas.height;
        chartCtx.clearRect(0, 0, w, h);

        if (chartData.length < 2) return;

        const total = people.length;
        const maxPoints = 400;
        const data = chartData.length > maxPoints ? chartData.slice(-maxPoints) : chartData;
        const step = w / (data.length - 1);

        // Draw stacked area
        const layers = [
            { key: 'deceased', color: 'rgba(107,114,128,', },
            { key: 'recovered', color: 'rgba(16,185,129,', },
            { key: 'vaccinated', color: 'rgba(168,85,247,', },
            { key: 'susceptible', color: 'rgba(59,130,246,', },
            { key: 'infected', color: 'rgba(239,68,68,', },
        ];

        // Stacked chart from bottom
        for (const layer of layers) {
            chartCtx.beginPath();
            chartCtx.moveTo(0, h);

            for (let i = 0; i < data.length; i++) {
                // Calculate cumulative Y for stacking
                let val = data[i][layer.key] / total;
                const yPos = h - val * h;
                chartCtx.lineTo(i * step, yPos);
            }

            chartCtx.lineTo((data.length - 1) * step, h);
            chartCtx.closePath();
            chartCtx.fillStyle = layer.color + '0.4)';
            chartCtx.fill();

            // Line on top
            chartCtx.beginPath();
            for (let i = 0; i < data.length; i++) {
                let val = data[i][layer.key] / total;
                const yPos = h - val * h;
                if (i === 0) chartCtx.moveTo(0, yPos);
                else chartCtx.lineTo(i * step, yPos);
            }
            chartCtx.strokeStyle = layer.color + '0.8)';
            chartCtx.lineWidth = 1.5;
            chartCtx.stroke();
        }

        // Axis labels
        chartCtx.fillStyle = 'rgba(136,150,179,0.5)';
        chartCtx.font = '10px "JetBrains Mono"';
        chartCtx.fillText('0%', 2, h - 4);
        chartCtx.fillText('100%', 2, 12);
        chartCtx.fillText('Time →', w - 50, h - 4);
    }

    // ── Log ──
    let logCount = 0;
    function addLog(msg, type = '') {
        const day = Math.floor(tick / 60);
        const entry = document.createElement('div');
        entry.className = 'log-entry' + (type ? ' ' + type : '');
        entry.innerHTML = `<span class="log-time">D${day}</span><span class="log-msg">${msg}</span>`;
        logEntries.appendChild(entry);
        logEntries.scrollTop = logEntries.scrollHeight;
        logCount++;
        // Limit entries
        if (logCount > 50) {
            logEntries.removeChild(logEntries.firstChild);
        }
    }

    // ── Main Loop ──
    let lastLogDay = -1;
    let finished = false;
    let loggedFirstRecovery = false;
    let loggedFirstDeath = false;
    let loggedPeak = false;
    let loggedHalf = false;
    let prevInfected = 0;

    function loop() {
        if (!running || paused) return;

        const params = getParams();
        const w = simCanvas.width, h = simCanvas.height;

        // Update people
        for (const p of people) p.update(params, w, h);

        // Process infections
        processInfections(params);

        tick++;
        const counts = countStates();
        updateStats(counts);

        // Record chart data every 3 ticks
        if (tick % 3 === 0) {
            chartData.push({ ...counts });
        }

        // Logging milestones
        const day = Math.floor(tick / 60);
        if (day !== lastLogDay && day % 5 === 0) {
            lastLogDay = day;
            addLog(`Infected: ${counts.infected} | Recovered: ${counts.recovered} | Deaths: ${counts.deceased}`);
        }

        // Check for first recovery
        if (counts.recovered === 1 && !loggedFirstRecovery) {
            loggedFirstRecovery = true;
            addLog('First recovery reported!', 'success');
        }

        // Check for first death
        if (counts.deceased === 1 && !loggedFirstDeath) {
            loggedFirstDeath = true;
            addLog('First fatality reported.', 'danger');
        }

        // Peak detection
        if (prevInfected > counts.infected && prevInfected === peakInfected && !loggedPeak && peakInfected > 5) {
            loggedPeak = true;
            addLog(`Peak infections reached: ${peakInfected}`, 'warn');
        }
        prevInfected = counts.infected;

        // Half infected
        if (counts.infected >= people.length * 0.5 && !loggedHalf) {
            loggedHalf = true;
            addLog('⚠ 50% of population infected!', 'danger');
        }

        // End condition
        if (counts.infected === 0 && tick > 60 && !finished) {
            finished = true;
            running = false;
            statusIndicator.className = 'status-indicator finished';
            statusIndicator.querySelector('.status-text').textContent = 'COMPLETE';
            addLog(`Simulation complete. Total infections: ${totalInfections}, Deaths: ${counts.deceased}`, 'warn');
            document.getElementById('btn-start').disabled = true;
            document.getElementById('btn-pause').disabled = true;
        }

        drawSim();
        drawChart();

        animId = requestAnimationFrame(loop);
    }

    // ── Buttons ──
    document.getElementById('btn-start').addEventListener('click', () => {
        if (!running) {
            initSimulation();
            running = true;
            paused = false;
            finished = false;
            loggedFirstRecovery = false;
            loggedFirstDeath = false;
            loggedPeak = false;
            loggedHalf = false;
            prevInfected = 0;
            overlay.classList.add('hidden');
            statusIndicator.className = 'status-indicator active';
            statusIndicator.querySelector('.status-text').textContent = 'RUNNING';
            document.getElementById('btn-pause').disabled = false;
            addLog('Pathogen deployed. Simulation started.', 'danger');
            loop();
        }
    });

    document.getElementById('btn-pause').addEventListener('click', () => {
        if (running && !finished) {
            paused = !paused;
            const btn = document.getElementById('btn-pause');
            if (paused) {
                btn.textContent = '▶ RESUME';
                statusIndicator.className = 'status-indicator paused';
                statusIndicator.querySelector('.status-text').textContent = 'PAUSED';
                addLog('Simulation paused.');
            } else {
                btn.textContent = '⏸ PAUSE';
                statusIndicator.className = 'status-indicator active';
                statusIndicator.querySelector('.status-text').textContent = 'RUNNING';
                addLog('Simulation resumed.');
                loop();
            }
        }
    });

    document.getElementById('btn-reset').addEventListener('click', () => {
        running = false;
        paused = false;
        finished = false;
        cancelAnimationFrame(animId);
        people = [];
        ripples = [];
        chartData = [];
        tick = 0;
        peakInfected = 0;
        totalInfections = 0;

        overlay.classList.remove('hidden');
        statusIndicator.className = 'status-indicator';
        statusIndicator.querySelector('.status-text').textContent = 'STANDBY';
        dayCounter.textContent = 'DAY 0';

        const counts = { susceptible: 0, infected: 0, recovered: 0, deceased: 0, vaccinated: 0 };
        updateStats(counts);
        document.getElementById('metric-r0').textContent = '0.00';
        document.getElementById('metric-peak').textContent = '0';

        document.getElementById('btn-start').disabled = false;
        document.getElementById('btn-pause').disabled = true;
        document.getElementById('btn-pause').textContent = '⏸ PAUSE';

        simCtx.clearRect(0, 0, simCanvas.width, simCanvas.height);
        chartCtx.clearRect(0, 0, chartCanvas.width, chartCanvas.height);

        logEntries.innerHTML = '<div class="log-entry"><span class="log-time">T+0</span><span class="log-msg">System reset. Awaiting deployment.</span></div>';
        logCount = 1;
    });

    // Reset params
    document.getElementById('btn-reset-params').addEventListener('click', () => {
        const defaults = { 'param-population': 300, 'param-initial-infected': 3, 'param-infection-radius': 25, 'param-infection-rate': 40, 'param-recovery-time': 200, 'param-mortality': 5, 'param-social-distance': 0, 'param-vaccination': 0, 'param-quarantine': 0 };
        for (const [id, val] of Object.entries(defaults)) {
            document.getElementById(id).value = val;
            document.getElementById(id).dispatchEvent(new Event('input'));
        }
    });

    // Speed buttons
    document.querySelectorAll('.btn-speed').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.btn-speed').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            speed = parseFloat(btn.dataset.speed);
        });
    });

    // ── Background Particles ──
    const bgContainer = document.getElementById('bg-particles');
    for (let i = 0; i < 20; i++) {
        const div = document.createElement('div');
        div.className = 'bg-virus';
        div.style.left = Math.random() * 100 + '%';
        div.style.top = Math.random() * 100 + '%';
        div.style.setProperty('--dx', (Math.random() - 0.5) * 400 + 'px');
        div.style.setProperty('--dy', (Math.random() - 0.5) * 400 + 'px');
        div.style.setProperty('--duration', (15 + Math.random() * 25) + 's');
        div.style.setProperty('--delay', (Math.random() * 10) + 's');
        bgContainer.appendChild(div);
    }

    // Initial draw
    drawSim();
})();

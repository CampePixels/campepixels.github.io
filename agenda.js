// Shows the open and taken times of the free first call. Tapping an open one brings Calendly's own form for that time.
// The times come from the studio's Worker (apps/worker/src/agenda.ts), which only says "open" or "taken".
const API = 'https://campepixels-worker.lucascampesatto.workers.dev/api/agenda';
/** Used only when the times cannot be read: Calendly's own calendar takes over. */
const CALENDLY = 'https://calendly.com/lucascampesatto/meeting';
const ZONE = 'America/Sao_Paulo';

const $ = (id) => document.getElementById(id);
const format = (options, timeZone = ZONE) => new Intl.DateTimeFormat('pt-BR', { timeZone, ...options });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }); // 2026-12-29
const clock = format({ hour: '2-digit', minute: '2-digit' });
// Days are handled as UTC midnights, so adding one never depends on the visitor's own clock.
const longDay = format({ weekday: 'long', day: 'numeric', month: 'long' }, 'UTC');
const dayMonth = format({ day: 'numeric', month: 'long' }, 'UTC');
const DAY = 86_400_000;
const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const asDate = (key) => new Date(`${key}T00:00:00Z`);
const addDays = (key, n) => new Date(asDate(key).getTime() + n * DAY).toISOString().slice(0, 10);
const monday = (key) => addDays(key, -((asDate(key).getUTCDay() + 6) % 7));

/** Day (2026-12-29) to its times, in order. */
let days = new Map();
let week = '';
let chosen = '';

function element(tag, props = {}, ...children) {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...children);
	return node;
}
const say = (text) => {
	$('aviso').textContent = text;
	$('aviso').hidden = !text;
};
const openTimes = (key) => (days.get(key) ?? []).filter((slot) => slot.free);
const count = (n) => (n === 0 ? 'nenhum horário livre' : n === 1 ? '1 horário livre' : `${n} horários livres`);

function drawWeek() {
	const keys = [...days.keys()];
	const last = addDays(week, 6);
	const sameMonth = week.slice(0, 7) === last.slice(0, 7);
	$('periodo').textContent = `${sameMonth ? asDate(week).getUTCDate() : dayMonth.format(asDate(week))} a ${dayMonth.format(asDate(last))}`;
	$('antes').disabled = week <= monday(keys[0]);
	$('depois').disabled = last >= keys.at(-1);
	$('dias').replaceChildren(
		...WEEKDAYS.map((name, i) => {
			const key = addDays(week, i);
			const button = element('button', { type: 'button', disabled: !days.has(key) }, element('span', { textContent: name }), element('b', { textContent: String(asDate(key).getUTCDate()) }));
			button.setAttribute('aria-label', `${longDay.format(asDate(key))}, ${count(openTimes(key).length)}`);
			button.setAttribute('aria-pressed', String(key === chosen));
			button.classList.toggle('cheio', days.has(key) && !openTimes(key).length);
			button.addEventListener('click', () => {
				chosen = key;
				drawWeek();
				$('dias').children[i].focus();
			});
			return button;
		})
	);
	drawTimes();
}

function drawTimes() {
	const slots = days.get(chosen) ?? [];
	$('dia').textContent = `${longDay.format(asDate(chosen))}, ${count(openTimes(chosen).length)}`;
	const part = (title, some) =>
		some.length
			? [
					element('h4', { textContent: title }),
					element(
						'ul',
						{ className: 'horas' },
						...some.map((slot) => {
							const button = element('button', { type: 'button', disabled: !slot.free }, clock.format(slot.at));
							if (slot.free) button.addEventListener('click', () => confirm(slot));
							else button.append(element('small', { textContent: 'ocupado' }));
							return element('li', {}, button);
						})
					)
				]
			: [];
	const morning = (slot) => Number(clock.format(slot.at).slice(0, 2)) < 12;
	$('horas').replaceChildren(
		element('h3', { textContent: longDay.format(asDate(chosen)) }),
		...part('Manhã', slots.filter(morning)),
		...part('Tarde', slots.filter((slot) => !morning(slot)))
	);
}

/** The first day of a week that still has an open time, or else its first day with any time. */
const pickDay = (from) => {
	const inWeek = [...days.keys()].filter((key) => key >= from && key <= addDays(from, 6));
	return inWeek.find((key) => openTimes(key).length) ?? inWeek[0] ?? from;
};
function move(step) {
	week = addDays(week, step * 7);
	chosen = pickDay(week);
	drawWeek();
	// At the last week the arrow just used is switched off, and the keyboard would lose its place.
	const [used, other] = step < 0 ? ['antes', 'depois'] : ['depois', 'antes'];
	$($(used).disabled ? other : used).focus();
}

function calendly(address, title) {
	const url = new URL(address);
	url.searchParams.set('embed_domain', location.hostname);
	url.searchParams.set('embed_type', 'Inline');
	url.searchParams.set('hide_event_type_details', '1');
	url.searchParams.set('utm_source', 'site'); // the CRM notes where the booking came from
	$('reserva').replaceChildren(element('iframe', { src: url.href, title }));
}

function confirm(slot) {
	$('escolha').hidden = true;
	$('confirmar').hidden = false;
	$('trocar').hidden = false;
	$('instrucao').hidden = false;
	$('escolhido').textContent = `${longDay.format(asDate(slot.day))}, às ${clock.format(slot.at)} (horário de Brasília)`;
	calendly(slot.url, 'Seus dados para a reserva');
	$('escolhido').focus({ preventScroll: true });
	$('agenda').scrollIntoView();
}

/** Without our own times, Calendly's calendar does the whole job. */
function fallBack() {
	say('');
	$('escolha').hidden = true;
	$('confirmar').hidden = false;
	$('trocar').hidden = true;
	$('instrucao').hidden = false;
	$('escolhido').textContent = 'Escolha o dia e o horário';
	calendly(CALENDLY, 'Agenda no Calendly');
}

async function load() {
	say('Buscando os horários…');
	$('escolha').hidden = true;
	$('confirmar').hidden = true;
	$('reserva').replaceChildren();
	try {
		const response = await fetch(API, { signal: AbortSignal.timeout(10_000) });
		if (!response.ok) throw new Error(`status ${response.status}`);
		const { slots } = await response.json();
		days = new Map();
		for (const { start, free, url } of slots) {
			const at = new Date(start);
			const day = dayKey.format(at);
			if (!days.has(day)) days.set(day, []);
			days.get(day).push({ at, day, free, url });
		}
	} catch {
		return fallBack();
	}
	const first = [...days.keys()].find((key) => openTimes(key).length);
	if (!first) return say('Não há horários livres nos próximos dias. Chame no Instagram.');
	// After "Trocar horário" the visitor finds the day they were on, if it still has open times.
	if (!openTimes(chosen).length) chosen = first;
	week = monday(chosen);
	say('');
	$('escolha').hidden = false;
	drawWeek();
}

$('antes').addEventListener('click', () => move(-1));
$('depois').addEventListener('click', () => move(1));
$('trocar').addEventListener('click', async () => {
	await load();
	document.querySelector('#dias [aria-pressed="true"]')?.focus();
});
addEventListener('message', ({ origin, data }) => {
	if (origin !== 'https://calendly.com') return;
	if (data?.event === 'calendly.page_height') {
		const height = Number.parseInt(data.payload?.height, 10);
		const frame = document.querySelector('#reserva iframe');
		// While it loads, Calendly reports a few pixels.
		if (frame && height > 400) frame.style.height = `${Math.min(height, 3000)}px`;
	}
	if (data?.event !== 'calendly.event_scheduled') return;
	$('escolhido').textContent = 'Conversa marcada';
	$('instrucao').hidden = true;
	$('marcada').hidden = false;
	$('trocar').hidden = true;
	$('escolhido').focus({ preventScroll: true });
	$('agenda').scrollIntoView();
});
load();

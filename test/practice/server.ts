import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Copies of common form shapes, hosted here so sending can be tested without a real employer. */
export interface Practice { url: string; sent: { path: string; body: string }[]; changeForm(on: boolean): void; wall(on: boolean): void; close(): Promise<void> }

const page = (body: string, script = ''): string => `<!doctype html><html><head><title>Practice</title><style>body{font:16px sans-serif;padding:20px}label{display:block;margin:8px 0 2px}</style></head><body>${body}<script>${script}</script></body></html>`;
const send = `async function send(e){e&&e.preventDefault();const d=new FormData(document.querySelector('form'));const o={};for(const [k,v] of d)o[k]=v instanceof File?'file:'+v.name:(o[k]?o[k]+'|'+v:v);await fetch(location.pathname,{method:'POST',body:JSON.stringify(o)});`;
const thanks = `document.body.innerHTML='<h1>Thank you for applying</h1><p>We have received your application.</p>'}`;

const SIMPLE = (extra: string): string => page(`<h1>Data Analyst</h1><form onsubmit="send(event)">
<label for="n">Full name *</label><input id="n" name="name" required>
<label for="e">Email *</label><input id="e" name="email" type="email" required>
<fieldset><legend>Can you legally work in the US? *</legend><label><input type="radio" name="work" value="y" required> Yes</label><label><input type="radio" name="work" value="n"> No</label></fieldset>
<label for="d">Highest degree</label><select id="d" name="degree"><option value="">Select...</option><option value="b">Bachelor's</option><option value="m">Master's</option></select>
<label for="r">Gender</label><select id="r" name="gender"><option value="">Please select</option><option>Female</option><option>Male</option><option>Decline to say</option></select>
<label for="w">Why this company? *</label><textarea id="w" name="why" required></textarea>
<label for="cv">Resume *</label><input id="cv" type="file" name="resume" required>
<label for="cl">Cover letter</label><input id="cl" type="file" name="letter">
<label><input type="checkbox" name="news" checked> Send me news about other jobs</label>${extra}
<label><input type="checkbox" name="agree" required> I agree to the arbitration agreement. Any dispute goes to arbitration. *</label>
<button type="submit">Submit application</button></form>`, send + thanks);

const MULTI = page(`<h1>Research Associate</h1><form><div id="s"></div></form>`, `
const data={};let step=0;const S=[
 '<label for=f>First name *</label><input id=f name=first required><label for=l>Last name *</label><input id=l name=last required>',
 '<label for=s1>Do you know SAS? *</label><select id=s1 name=sas required onchange="document.getElementById(\\'more\\').hidden=this.value!==\\'Yes\\'"><option value="">Select</option><option>Yes</option><option>No</option></select><div id=more hidden><label for=y>Years using SAS *</label><input id=y name=years required></div>',
 '<p>Check your application and send it.</p>'];
function draw(){document.getElementById('s').innerHTML=S[step]+(step<2?'<button type=button onclick=go()>Next</button>':'<button type=button onclick=fin()>Submit application</button>')}
function go(){for(const i of document.querySelectorAll('input,select')){if(i.offsetParent&&!i.value)return;data[i.name]=i.value}step++;draw()}
async function fin(){await fetch(location.pathname,{method:'POST',body:JSON.stringify(data)});${thanks}
draw();`);

const COMBO = page(`<h1>Combo</h1><form onsubmit="send(event)"><label id="cl" for="c">Country *</label>
<div class="select__control"><span class="single-value"></span><input id="c" role="combobox" aria-autocomplete="list" aria-labelledby="cl" aria-controls="lb" aria-required="true" autocomplete="off"><input type="hidden" name="country"></div><div id="lb" role="listbox" hidden></div>
<label for="p">Phone *</label><input id="p" name="phone" required><button>Submit</button></form>`, `${send}${thanks}
const O=['Canada','United Kingdom','United States'],c=document.getElementById('c'),lb=document.getElementById('lb');
function open_(){lb.hidden=false;lb.innerHTML='';for(const o of O.filter(o=>o.toLowerCase().includes(c.value.toLowerCase()))){const d=document.createElement('div');d.setAttribute('role','option');d.textContent=o;d.onclick=()=>{document.querySelector('.single-value').textContent=o;document.querySelector('[name=country]').value=o;c.value='';lb.hidden=true};lb.append(d)}}
c.onclick=open_;c.oninput=open_;c.onkeydown=e=>{if(e.key==='Escape')lb.hidden=true}`);

const PLACE = page(`<style>.dropdown-container{display:none}</style><form onsubmit="event.preventDefault();if(!sel.value){x.textContent='Pick a location';return}send()">
<label for=a>Full name *</label><input id=a name=name required><label for=b>Email *</label><input id=b name=email required>
<ul><li><label><div>Current location <span>✱</span></div><div><input id=loc type=text name=location required autocomplete=off><input id=sel type=hidden name=selected><div class="dropdown-container" id=box><div class="dropdown-results" id=res></div><div>No location found. Try entering a different location</div><div><svg width=16 height=16><path d="M0 0h16v16"></path></svg></div></div></div></label></li></ul>
<div role=alert id=x></div><button>Submit</button></form>`, `${send}${thanks}
let t;loc.oninput=()=>{sel.value='';clearTimeout(t);t=setTimeout(()=>{box.style.display='block';res.innerHTML='';for(const o of ['Indianapolis, IA, USA','Indianapolis, IN, USA']){const d=document.createElement('div');d.textContent=o;d.onclick=()=>{loc.value=o;sel.value=o;box.style.display='none'};res.append(d)}},400)}`);

const TWO = '<label for=a>Full name *</label><input id=a name=name required><label for=b>Email *</label><input id=b name=email required>';
const PAGES: Record<string, string> = {
  // Only an "Apply now" button, and no field that says name, resume or phone.
  '/quick': page('<h1>Data Analyst</h1><form onsubmit="send(event)"><label for=a>Email *</label><input id=a name=email required><label for=b>LinkedIn URL</label><input id=b name=link><button>Apply now</button></form>', send + thanks),
  // One click would send it: nothing to fill in.
  '/oneclick': page('<h1>Data Analyst</h1><form onsubmit="send(event)"><input type=hidden name=who value=maya><button>Apply</button></form>', send + thanks),
  // An alert that was there all along, and a slow server.
  '/banner': page(`<div role=alert>We are hiring in Boston too!</div><form onsubmit="event.preventDefault();send()">${TWO}<button>Submit</button></form>`, `${send.replace("await fetch(location.pathname", "await fetch(location.pathname+'?slow'")}${thanks}`),
  // Asks for a check after Submit was pressed.
  '/latecheck': page(`<form onsubmit="event.preventDefault();document.getElementById('c').hidden=false">${TWO}<button>Submit</button></form><div id=c hidden><iframe src="/hcaptcha" width=300 height=90></iframe></div>`),
  // Thanks people before they applied, and wants a check before Submit.
  '/thanksfirst': page(`<p>Thank you for your interest in Northlake Health.</p><form onsubmit="send(event)">${TWO}<button>Submit</button></form><iframe src="/hcaptcha" width=300 height=90></iframe>`, send + thanks),
  // The server fails after taking the form.
  '/broken': page(`<div class=error id=x></div><form onsubmit="event.preventDefault();send()">${TWO}<button>Submit</button></form>`, `${send.replace("await fetch(location.pathname", "await fetch(location.pathname+'?fail'")}document.getElementById('x').textContent='Something went wrong'}`),
  // Two pages with a notice that never goes away, and a list with no empty choice.
  '/notice': page('<div role=alert>Applications close on Friday.</div><form onsubmit="send(event)"><div id=s1><label for=a>Full name *</label><input id=a name=name required><button type=button onclick="s1.hidden=true;s2.hidden=false">Next</button></div><div id=s2 hidden><label for=v>Will you need visa sponsorship?</label><select id=v name=visa><option>No</option><option>Yes</option></select><button>Submit application</button><button type=button>Save and finish later</button></div></form>', send + thanks),
  '/hcaptcha': page('Tick to go on'),
  '/walled': page(`<form onsubmit="send(event)">${TWO}<button>Submit</button></form>`, send + thanks),
  // The site chose "Yes" on something only the person may agree to.
  '/preset': page(`<form onsubmit="send(event)">${TWO}<fieldset><legend>I consent to data processing by partners</legend><label><input type=radio name=ok value=y checked> Yes</label><label><input type=radio name=ok value=n> No</label></fieldset><button>Submit</button></form>`, send + thanks),
  // A place that only counts when it is picked from the site's own list, which says nothing to screen readers.
  '/place': PLACE,
  // A box with suggestions that never come, where Enter sends the form.
  '/enter': page('<form onsubmit="send(event)"><label for=k>Skills</label><input id=k name=skills role=combobox aria-autocomplete=both><button type=submit>Submit application</button></form>', send + thanks),
  // Ashby's shape: Yes and No are buttons over a hidden box, and the star of a required question is only drawn by the styles.
  '/yesno': page(`<style>.must::after{content:"*"}</style><form onsubmit="event.preventDefault();if(document.querySelectorAll('[aria-pressed=true]').length<2||!document.getElementById('ok').checked)return;send()">${TWO}
${[['auth', 'Can you legally work in the US?'], ['office', 'Are you able to work from our office three days per week?']].map(([n, q]) => `<div><label class=must for=${n}>${q}</label><div role=group><button type=button aria-pressed=false onclick="pick(this)">Yes</button><button type=button aria-pressed=false onclick="pick(this)">No</button><input type=checkbox tabindex=-1 name=${n} style="display:none"></div></div>`).join('')}
<fieldset style="border:0"><label class=must for=group>Arbitration</label><div><span><input type=checkbox id=ok name=arbitration></span><label for=ok>I acknowledge the arbitration agreement</label></div></fieldset>
<fieldset style="border:0"><label for=group2>Updates</label><div><span><input type=checkbox id=news name=news></span><label for=news>I agree to be contacted about other jobs</label></div></fieldset><button>Submit application</button></form>`,
  `function pick(b){for(const x of b.parentElement.querySelectorAll('button'))x.setAttribute('aria-pressed',x===b);const i=b.parentElement.querySelector('input');i.checked=true;i.value=b.textContent}${send}${thanks}`),
  // A choice that reads like a "choose one" hint, with the question outside the list.
  '/languages': page(`<form onsubmit="send(event)">${TWO}<div><div>Language Skill(s) (Check all that apply)<span>✱</span></div><div><ul>${['English', 'Hindi', 'Choose not to disclose'].map(o => `<li><label><input type=checkbox name=lang value="${o}" required><span>${o}</span></label></li>`).join('')}</ul></div></div><button>Submit</button></form>`, send + thanks),
  // Wipes the first thing typed, as sites do while they are still reading the resume.
  '/wipes': page(`<form onsubmit="send(event)">${TWO}<button>Submit</button></form>`, `let n=0;document.getElementById('a').oninput=e=>{if(!n++)e.target.value=''};${send}${thanks}`),
  '/multi': MULTI,
  '/combo': COMBO,
  '/job': page('<h1>Data Analyst</h1><p>Numbers all day.</p><a href="/simple" target="_blank">Apply now</a><a href="/other">Share</a>'),
  '/login': page('<h1>Sign in</h1><label for=u>Email</label><input id=u><label for=p>Password</label><input id=p type=password><button>Sign in</button>'),
  '/human': page('<h1>One moment</h1><p>Please verify you are human to continue.</p>'),
  '/closed': page('<h1>Sorry</h1><p>This job is no longer accepting applications.</p>'),
  '/silent': page('<form onsubmit="send(event)"><label for=a>Full name *</label><input id=a name=name required><label for=b>Email *</label><input id=b name=email required><button>Submit</button></form>', `${send}document.querySelector('button').remove()}`),
  '/reject': page('<form onsubmit="event.preventDefault();document.getElementById(\'x\').textContent=\'Email is not valid\'"><label for=a>Full name *</label><input id=a required><label for=b>Email *</label><input id=b required><div role=alert id=x></div><button>Submit</button></form>'),
};

export async function startPractice(): Promise<Practice> {
  let sent: Practice['sent'] = [];
  let changed = false;
  let walled = false;
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (req.method === 'POST') {
      let body = '';
      req.on('data', d => { body += String(d); });
      req.on('end', () => { sent = [...sent, { path, body }]; if (req.url?.includes('fail')) res.statusCode = 502; setTimeout(() => res.end('ok'), req.url?.includes('slow') ? 2500 : 0); });
      return;
    }
    const html = path === '/simple' || path === '/changing' ? SIMPLE(changed && path === '/changing' ? '<label for="z">Notice period *</label><input id="z" name="notice" required>' : '') : path === '/walled' && walled ? PAGES['/human'] : PAGES[path];
    res.writeHead(html ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html ?? page('<h1>Not found</h1>'));
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    get sent() { return sent; },
    changeForm(on) { changed = on; },
    wall(on) { walled = on; },
    close: () => new Promise(r => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

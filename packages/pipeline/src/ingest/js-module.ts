import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RawDocument } from '@webrag/core';

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function extractPortfolioModule(mod: Record<string, unknown>, filePath: string): RawDocument {
  const blocks: RawDocument['blocks'] = [];
  const profile = mod.profile as Record<string, unknown> | undefined;
  const talks = (Array.isArray(mod.talks) ? mod.talks : []) as Array<Record<string, unknown>>;
  const hackathon = mod.hackathon as Record<string, unknown> | undefined;
  const experience = (Array.isArray(mod.experience) ? mod.experience : []) as Array<Record<string, unknown>>;
  const education = (Array.isArray(mod.education) ? mod.education : []) as Array<Record<string, unknown>>;
  const accomplishments = (Array.isArray(mod.accomplishments) ? mod.accomplishments : []) as Array<Record<string, unknown>>;
  const projects = (Array.isArray(mod.projects) ? mod.projects : []) as Array<Record<string, unknown>>;

  const personName = asString(profile?.name) || 'the owner';
  if (profile) {
    const aboutArr = Array.isArray(profile.about) ? profile.about.map(asString).filter(Boolean) : [];
    blocks.push({
      heading: `Who is ${personName}?`,
      anchor: 'about',
      text: `${personName} is a ${asString(profile.title)} at ${asString(profile.company)} based in ${asString(profile.location)}. ${asString(profile.tagline)} ${aboutArr.join(' ')}`.trim(),
      meta: { categoryHint: 'bio_or_fact', entityHint: [personName, asString(profile.company)] }
    });

    if (Array.isArray(profile.skills) && profile.skills.length > 0) {
      const skills = profile.skills.map(asString).filter(Boolean);
      blocks.push({
        heading: `What are ${personName}'s core skills and tech stack?`,
        anchor: 'about',
        text: `${personName}'s core technical skills and focus areas include: ${skills.join(', ')}.`,
        meta: { categoryHint: 'bio_or_fact', entityHint: skills }
      });
    }

    const contactParts: string[] = [];
    if (asString(profile.email)) contactParts.push(`Email: ${asString(profile.email)}`);
    if (asString(profile.linkedin)) contactParts.push(`LinkedIn: ${asString(profile.linkedin)}`);
    if (asString(profile.sessionize)) contactParts.push(`Sessionize: ${asString(profile.sessionize)}`);
    if (asString(profile.gitnation)) contactParts.push(`GitNation: ${asString(profile.gitnation)}`);
    blocks.push({
      heading: `How can I contact or connect with ${personName}?`,
      anchor: 'contact',
      text: `You can reach ${personName} via ${contactParts.join(', ')}. Based in ${asString(profile.location)}.${!asString(profile.email) ? ' (Direct email is not publicly listed yet; use LinkedIn to connect.)' : ''}`,
      meta: {
        categoryHint: 'contact',
        linksJson: JSON.stringify(
          [
            profile.linkedin ? { label: 'LinkedIn', url: asString(profile.linkedin) } : null,
            profile.sessionize ? { label: 'Sessionize', url: asString(profile.sessionize) } : null,
            profile.gitnation ? { label: 'GitNation', url: asString(profile.gitnation) } : null
          ].filter(Boolean)
        )
      }
    });
  }

  for (const t of talks) {
    const type = asString(t.type) || 'talk';
    const event = asString(t.event);
    const title = asString(t.title);
    const date = asString(t.date);
    const place = asString(t.place);
    const summary = asString(t.summary);
    const links = [
      t.videoUrl ? { label: asString(t.videoLabel) || 'Watch video', url: asString(t.videoUrl) } : null,
      t.podcastUrl ? { label: asString(t.podcastLabel) || 'Podcast', url: asString(t.podcastUrl) } : null,
      t.speakerUrl ? { label: 'Speaker page', url: asString(t.speakerUrl) } : null,
      t.eventUrl ? { label: 'Event page', url: asString(t.eventUrl) } : null
    ].filter(Boolean);

    blocks.push({
      heading: `${event}: ${title}`,
      anchor: 'speaking',
      text: `${personName} ${type === 'panel' ? 'joined a panel discussion' : type === 'advisory' ? 'served as an advisory board member' : 'spoke'} at ${event} (${date}, ${place}). Title: "${title}". ${summary}`.trim(),
      meta: {
        categoryHint: type === 'advisory' ? 'bio_or_fact' : 'event_talk',
        talkType: type,
        event,
        date,
        place,
        folder: asString(t.folder),
        linksJson: JSON.stringify(links)
      }
    });
  }

  if (talks.length > 0) {
    const talkOnly = talks.filter((t) => t.type === 'talk');
    const panels = talks.filter((t) => t.type === 'panel');
    blocks.push({
      heading: `Where did ${personName} speak in 2026?`,
      anchor: 'speaking',
      text: `In 2026, ${personName} gave ${talkOnly.length} conference talks and ${panels.length} panel discussions: ${talkOnly.map((t) => asString(t.event)).join(', ')}. Panels at ${panels.map((p) => `${asString(p.event)} (${asString(p.title)})`).join('; ')}.`,
      meta: {
        categoryHint: 'event_talk',
        linksJson: JSON.stringify(
          profile?.sessionize ? [{ label: 'Sessionize profile', url: asString(profile.sessionize) }] : []
        )
      }
    });
  }

  if (hackathon) {
    blocks.push({
      heading: `${asString(hackathon.name)} — ${asString(hackathon.role)}`,
      anchor: 'advisory',
      text: `${personName} served as ${asString(hackathon.role)} for ${asString(hackathon.name)} (${asString(hackathon.period)}). ${asString(hackathon.text)}`.trim(),
      meta: { categoryHint: 'bio_or_fact' }
    });
  }

  for (const p of projects) {
    const stack = Array.isArray(p.stack) ? p.stack.map(asString).filter(Boolean) : [];
    const metrics = Array.isArray(p.metrics)
      ? (p.metrics as Array<Record<string, unknown>>).map((m) => `${asString(m.k)}: ${asString(m.v)}`).filter(Boolean)
      : [];
    blocks.push({
      heading: asString(p.title),
      anchor: 'projects',
      text: `${asString(p.title)} (${asString(p.badge)}, ${asString(p.status)}). ${asString(p.subtitle)} Problem: ${asString(p.problem)} Solution: ${asString(p.solution)} Tech stack: ${stack.join(', ')}. Highlights: ${metrics.join('; ')}.`.trim(),
      meta: {
        categoryHint: 'project',
        projectId: asString(p.id),
        status: asString(p.status),
        badge: asString(p.badge),
        entityHint: stack
      }
    });
  }

  for (const e of experience) {
    const text = asString(e.text);
    blocks.push({
      heading: `${asString(e.role)} at ${asString(e.org)}`,
      anchor: 'experience',
      text: `${asString(e.role)} at ${asString(e.org)} (${asString(e.period)}, ${asString(e.place)}). ${text}`.trim(),
      meta: { categoryHint: 'bio_or_fact', entityHint: [asString(e.org)] }
    });
  }

  if (education.length > 0) {
    blocks.push({
      heading: `What is ${personName}'s education background?`,
      anchor: 'experience',
      text: education.map((ed) => `${asString(ed.degree)} from ${asString(ed.school)} (${asString(ed.period)})`).join('; ') + '.',
      meta: { categoryHint: 'bio_or_fact' }
    });
  }

  if (accomplishments.length > 0) {
    blocks.push({
      heading: `What are ${personName}'s recent awards and highlights?`,
      anchor: 'achievements',
      text: accomplishments.map((a) => `${asString(a.title)} — ${asString(a.text)}`).join('. ') + '.',
      meta: { categoryHint: 'bio_or_fact' }
    });
  }

  return {
    id: `js-module:${path.basename(filePath)}`,
    sourcePath: filePath,
    kind: 'js-module',
    title: personName,
    blocks,
    warnings: []
  };
}

function extractGenericModule(mod: Record<string, unknown>, filePath: string): RawDocument {
  const blocks: RawDocument['blocks'] = [];
  for (const [key, val] of Object.entries(mod)) {
    if (key === 'default' && val && typeof val === 'object') continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string' && item.trim()) {
          blocks.push({ heading: key, text: item.trim() });
        } else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const heading = asString(obj.title) || asString(obj.question) || asString(obj.name) || key;
          const body = Object.entries(obj)
            .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
            .map(([k, v]) => `${k}: ${String(v)}`)
            .join('. ');
          if (body) blocks.push({ heading, text: body });
        }
      }
    } else if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      const body = Object.entries(obj)
        .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join('. ');
      if (body) blocks.push({ heading: key, text: body });
    }
  }
  return {
    id: `js-module:${path.basename(filePath)}`,
    sourcePath: filePath,
    kind: 'js-module',
    title: path.basename(filePath),
    blocks,
    warnings: []
  };
}

export async function ingestJsModule(
  filePath: string,
  adapter: 'auto' | 'portfolio' = 'auto'
): Promise<RawDocument> {
  const abs = path.resolve(filePath);
  const url = pathToFileURL(abs).href;
  const mod = (await import(url)) as Record<string, unknown>;
  const isPortfolio =
    adapter === 'portfolio' ||
    ('profile' in mod && ('talks' in mod || 'projects' in mod));
  return isPortfolio ? extractPortfolioModule(mod, abs) : extractGenericModule(mod, abs);
}

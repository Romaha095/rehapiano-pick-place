import { ContactEpisodes } from './contact-episodes.js';
import { accumulateContactTime, contactCommandTimes } from './building-collisions.js';

export function emptyPassageContacts() {
    return { count: 0, contact_ms: 0, details: [], faces: [] };
}

/** Merge disjoint observation windows while retaining each actual obstacle, body, face and command. */
export function mergePassageContacts(target, source, countAttempts = false) {
    target.count += source.count;
    target.contact_ms += source.contact_ms;
    for (const contact of source.faces ?? []) {
        let face = target.faces.find((entry) => entry.obstacle_id === contact.obstacle_id && entry.side === contact.side);
        if (!face) {
            face = { obstacle_id: contact.obstacle_id, side: contact.side, count: 0, contact_ms: 0 };
            target.faces.push(face);
        }
        face.count += contact.count;
        face.contact_ms += contact.contact_ms;
    }
    for (const contact of source.details) {
        const { obstacle_id, body, side } = contact;
        let detail = target.details.find((entry) => entry.obstacle_id === obstacle_id && entry.body === body && entry.side === side);
        if (!detail) {
            detail = { obstacle_id, body, side, count: 0, contact_ms: 0, command_ms: contactCommandTimes() };
            if (countAttempts) detail.attempt_count = 0;
            target.details.push(detail);
        }
        if (countAttempts) detail.attempt_count++;
        detail.count += contact.count;
        detail.contact_ms += contact.contact_ms;
        for (const key of Object.keys(detail.command_ms)) detail.command_ms[key] += contact.command_ms[key];
    }
}

/** One local approach window over the existing collision tracker's deduplicated observations. */
export class PassageContacts {
    constructor(group, now) {
        this.group = group;
        this.lastTime = now;
        this.count = 0;
        this.contact_ms = 0;
        this.active = false;
        this.command = null;
        this.details = new Map();
        this.activeDetails = new Map();
        this.nextDetails = new Map();
        this.faces = new Map();
        this.activeFaces = new Set();
        this.nextFaces = new Set();
        this.episodes = new ContactEpisodes();
    }

    observe(now, collisions, contacting) {
        const dt = now - this.lastTime;
        if (this.active) this.contact_ms += dt;
        if (!contacting && this.active) this.episodes.end('global', now);
        if (contacting && !this.active && this.episodes.startsEpisode('global', now)) this.count++;
        for (const detail of this.activeDetails.values()) accumulateContactTime(detail, this.command, dt);
        for (const key of this.activeFaces) this.faces.get(key).contact_ms += dt;
        if (contacting) {
            this.nextDetails.clear();
            this.nextFaces.clear();
            for (const [key, contact] of collisions.activeDetails) {
                if (!this.group.has(contact.obstacle_id)) continue;
                const faceKey = `${contact.obstacle_id}:${contact.side}`;
                if (!this.nextFaces.has(faceKey)) {
                    let face = this.faces.get(faceKey);
                    if (!face) {
                        face = { obstacle_id: contact.obstacle_id, side: contact.side, count: 0, contact_ms: 0 };
                        this.faces.set(faceKey, face);
                    }
                    if (!this.activeFaces.has(faceKey) && this.episodes.startsEpisode(`face:${faceKey}`, now)) face.count++;
                    this.nextFaces.add(faceKey);
                }
                let detail = this.details.get(key);
                if (!detail) {
                    const { obstacle_id, body, side } = contact;
                    detail = { obstacle_id, body, side, count: 0, contact_ms: 0, command_ms: contactCommandTimes() };
                    this.details.set(key, detail);
                }
                if (!this.activeDetails.has(key) && this.episodes.startsEpisode(`detail:${key}`, now)) detail.count++;
                this.nextDetails.set(key, detail);
            }
            for (const key of this.activeDetails.keys()) if (!this.nextDetails.has(key)) this.episodes.end(`detail:${key}`, now);
            for (const key of this.activeFaces) if (!this.nextFaces.has(key)) this.episodes.end(`face:${key}`, now);
            const previous = this.activeDetails;
            this.activeDetails = this.nextDetails;
            this.nextDetails = previous;
            const previousFaces = this.activeFaces;
            this.activeFaces = this.nextFaces;
            this.nextFaces = previousFaces;
        } else {
            for (const key of this.activeDetails.keys()) this.episodes.end(`detail:${key}`, now);
            for (const key of this.activeFaces) this.episodes.end(`face:${key}`, now);
            this.activeDetails.clear();
            this.activeFaces.clear();
        }
        this.command = collisions.command;
        this.active = contacting;
        this.lastTime = now;
    }

    snapshot() {
        return { count: this.count, contact_ms: this.contact_ms, details: [...this.details.values()], faces: [...this.faces.values()] };
    }
}

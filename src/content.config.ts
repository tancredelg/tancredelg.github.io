import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { TECHNOLOGY_IDS } from './data/technologies'

export const WORK_TYPES = ['Industry', 'Research', 'Club', 'Course', 'Personal'] as const
export const WORK_DOMAINS = ['Robotics & AI', 'Systems', 'Graphics & Games', 'Web'] as const

const work = defineCollection({
    loader: glob({ pattern: '**/*.md', base: './src/content/work' }),
    schema: ({ image }) =>
        z.object({
            title: z.string(),
            organization: z.string().optional(),
            organizationLogo: image().optional(),
            role: z.string().optional(),
            summary: z.string(),
            section: z.enum(['experience', 'project']).default('project'),
            tier: z.enum(['featured', 'archive']).default('archive'),
            order: z.number().optional(),
            startDate: z.string().regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM'),
            endDate: z
                .string()
                .regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM')
                .optional(),
            dateLabel: z.string().optional(),
            type: z.enum(WORK_TYPES),
            domains: z.array(z.enum(WORK_DOMAINS)).min(1),
            technologies: z.array(z.enum(TECHNOLOGY_IDS)).default([]),
            cover: image().optional(),
            coverVideo: z.string().optional(),
            coverAlt: z.string().optional(),
            visibility: z.enum(['private', 'unpublished']).optional(),
            links: z
                .object({
                    code: z.url().optional(),
                    paper: z.url().optional(),
                    poster: z.url().optional(),
                    report: z.url().optional(),
                    demo: z.url().optional(),
                    video: z.url().optional(),
                    website: z.url().optional(),
                })
                .optional(),
        }),
})

const profile = defineCollection({
    loader: glob({ pattern: 'profile.yaml', base: './src/content/profile' }),
    schema: ({ image }) =>
        z.object({
            greeting: z.string(),
            firstName: z.string(),
            lastName: z.string(),
            location: z.string().optional(),
            portrait: image(),
            portraitAlt: z.string(),
            bio: z.array(z.string()).min(1),
            contacts: z.array(
                z.object({
                    label: z.string(),
                    shorthand: z.string(),
                    url: z.string(),
                    icon: z.enum(['github', 'linkedin', 'email', 'scholar', 'cv']),
                }),
            ),
            education: z.array(
                z.object({
                    institution: z.string(),
                    url: z.url(),
                    logo: image().optional(),
                    degree: z.string(),
                    period: z.string(),
                    focus: z.string(),
                }),
            ),
        }),
})

export const collections = { work, profile }

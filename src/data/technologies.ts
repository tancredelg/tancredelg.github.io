import type { ImageMetadata } from 'astro'

import pythonLogo from '../assets/logos-icons/python-logo-only-cropped.png'
import javaLogo from '../assets/logos-icons/java-logo-small.svg'
import cLogo from '../assets/logos-icons/c-logo.svg'
import cppLogo from '../assets/logos-icons/c++-logo.svg'
import jsLogo from '../assets/logos-icons/js-logo.svg'
import unrealLogo from '../assets/logos-icons/unreal-engine-logo.svg'
import unityLogo from '../assets/logos-icons/unity-logo.svg'
import flaskLogo from '../assets/logos-icons/flask-logo-cropped.png'
import sqliteLogo from '../assets/logos-icons/sqlite-logo.svg'
import tailwindLogo from '../assets/logos-icons/tailwindcss-mark.d52e9897.svg'
import zookeeperLogo from '../assets/logos-icons/apache-zookeeper-logo.png'
import openaiLogo from '../assets/logos-icons/OpenAI-white-monoblossom.svg'
import opencvLogo from '../assets/logos-icons/opencv-logo.webp'
import modernglLogo from '../assets/logos-icons/moderngl-logo.png'
import ollamaLogo from '../assets/logos-icons/ollama-logo.png'
import geminiLogo from '../assets/logos-icons/gemini-logo.svg'
import dspyLogo from '../assets/logos-icons/dspy-logo.png'
import cvxpyLogo from '../assets/logos-icons/cvxpy-logo-light.png'
import casadiLogo from '../assets/logos-icons/casadi-logo-light.svg'
import webotsLogo from '../assets/logos-icons/webots-logo.png'
import thymioLogo from '../assets/logos-icons/thymio-logo.png'

export type TechLogo =
    | { type: 'img'; value: ImageMetadata }
    | { type: 'svg'; value: ((props: Record<string, unknown>) => unknown) | ImageMetadata }
    | { type: 'text'; value: string }

export interface TechEntry {
    title: string
    url: string
    logo: TechLogo
}

export const technologies = {
    python: {
        title: 'Python',
        url: 'https://www.python.org/',
        logo: { type: 'img', value: pythonLogo },
    },
    cpp: {
        title: 'C++',
        url: 'https://isocpp.org/',
        logo: { type: 'svg', value: cppLogo },
    },
    c: {
        title: 'C',
        url: 'https://www.c-language.org/',
        logo: { type: 'svg', value: cLogo },
    },
    java: {
        title: 'Java',
        url: 'https://www.java.com/',
        logo: { type: 'svg', value: javaLogo },
    },
    js: {
        title: 'JavaScript',
        url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
        logo: { type: 'svg', value: jsLogo },
    },
    pytorch: {
        title: 'PyTorch',
        url: 'https://pytorch.org/',
        logo: { type: 'text', value: 'PyTorch' },
    },
    lightning: {
        title: 'PyTorch Lightning',
        url: 'https://lightning.ai/docs/pytorch/stable/',
        logo: { type: 'text', value: 'Lightning' },
    },
    hydra: {
        title: 'Hydra',
        url: 'https://hydra.cc/',
        logo: { type: 'text', value: 'Hydra' },
    },
    wandb: {
        title: 'Weights & Biases',
        url: 'https://wandb.ai/',
        logo: { type: 'text', value: 'W&B' },
    },
    vllm: {
        title: 'vLLM',
        url: 'https://docs.vllm.ai/',
        logo: { type: 'text', value: 'vLLM' },
    },
    verl: {
        title: 'verl',
        url: 'https://github.com/volcengine/verl',
        logo: { type: 'text', value: 'verl' },
    },
    nuscenes: {
        title: 'nuScenes',
        url: 'https://www.nuscenes.org/',
        logo: { type: 'text', value: 'nuScenes' },
    },
    openmmlab: {
        title: 'OpenMMLab',
        url: 'https://openmmlab.com/',
        logo: { type: 'text', value: 'OpenMMLab' },
    },
    nuplan: {
        title: 'nuPlan',
        url: 'https://www.nuscenes.org/nuplan',
        logo: { type: 'text', value: 'nuPlan' },
    },
    ros2: {
        title: 'ROS 2',
        url: 'https://docs.ros.org/',
        logo: { type: 'text', value: 'ROS 2' },
    },
    'isaac-sim': {
        title: 'NVIDIA Isaac Sim',
        url: 'https://developer.nvidia.com/isaac/sim',
        logo: { type: 'text', value: 'Isaac Sim' },
    },
    'isaac-lab': {
        title: 'NVIDIA Isaac Lab',
        url: 'https://isaac-sim.github.io/IsaacLab/',
        logo: { type: 'text', value: 'Isaac Lab' },
    },
    jetson: {
        title: 'NVIDIA Jetson',
        url: 'https://www.nvidia.com/en-us/autonomous-machines/embedded-systems/',
        logo: { type: 'text', value: 'Jetson' },
    },
    docker: {
        title: 'Docker',
        url: 'https://www.docker.com/',
        logo: { type: 'text', value: 'Docker' },
    },
    cvxpy: {
        title: 'CVXPY',
        url: 'https://www.cvxpy.org/',
        logo: { type: 'img', value: cvxpyLogo },
    },
    casadi: {
        title: 'CasADi',
        url: 'https://web.casadi.org/',
        logo: { type: 'img', value: casadiLogo },
    },
    webots: {
        title: 'Webots',
        url: 'https://cyberbotics.com/',
        logo: { type: 'img', value: webotsLogo },
    },
    thymio: {
        title: 'Thymio',
        url: 'https://www.thymio.org/',
        logo: { type: 'img', value: thymioLogo },
    },
    opencv: {
        title: 'OpenCV',
        url: 'https://opencv.org/',
        logo: { type: 'img', value: opencvLogo },
    },
    dspy: {
        title: 'DSPy',
        url: 'https://dspy.ai/',
        logo: { type: 'img', value: dspyLogo },
    },
    gemini: {
        title: 'Gemini API',
        url: 'https://ai.google.dev/gemini-api/docs/',
        logo: { type: 'svg', value: geminiLogo },
    },
    ollama: {
        title: 'Ollama',
        url: 'https://ollama.com/',
        logo: { type: 'img', value: ollamaLogo },
    },
    openai: {
        title: 'OpenAI',
        url: 'https://openai.com/api/',
        logo: { type: 'svg', value: openaiLogo },
    },
    alfworld: {
        title: 'ALFWorld',
        url: 'https://alfworld.github.io/',
        logo: { type: 'text', value: 'ALFWorld' },
    },
    unreal: {
        title: 'Unreal Engine',
        url: 'https://www.unrealengine.com/',
        logo: { type: 'svg', value: unrealLogo },
    },
    unity: {
        title: 'Unity',
        url: 'https://unity.com/',
        logo: { type: 'svg', value: unityLogo },
    },
    flask: {
        title: 'Flask',
        url: 'https://flask.palletsprojects.com/',
        logo: { type: 'img', value: flaskLogo },
    },
    htmx: {
        title: 'htmx',
        url: 'https://htmx.org/',
        logo: { type: 'text', value: 'htmx' },
    },
    sqlite: {
        title: 'SQLite',
        url: 'https://sqlite.org/',
        logo: { type: 'svg', value: sqliteLogo },
    },
    tailwind: {
        title: 'Tailwind CSS',
        url: 'https://tailwindcss.com/',
        logo: { type: 'svg', value: tailwindLogo },
    },
    zookeeper: {
        title: 'Apache ZooKeeper',
        url: 'https://zookeeper.apache.org/',
        logo: { type: 'img', value: zookeeperLogo },
    },
    moderngl: {
        title: 'ModernGL',
        url: 'https://moderngl.readthedocs.io/',
        logo: { type: 'img', value: modernglLogo },
    },
} as const satisfies Record<string, TechEntry>

export type TechnologyId = keyof typeof technologies

export const TECHNOLOGY_IDS = Object.keys(technologies) as [TechnologyId, ...TechnologyId[]]

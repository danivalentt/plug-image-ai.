
/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type, GeneratedImage } from '@google/genai';
import JSZip from 'jszip';

// --- DOM Elements ---
const brandNameEl = document.getElementById('brand_name') as HTMLInputElement;
const visualIdentityEl = document.getElementById('visual_identity') as HTMLTextAreaElement;
const colorPaletteEl = document.getElementById('color_palette') as HTMLInputElement;
const artStyleEl = document.getElementById('art_style') as HTMLInputElement;
const sizeEl = document.getElementById('size') as HTMLInputElement;
const themesEl = document.getElementById('themes') as HTMLTextAreaElement;
const variationsEl = document.getElementById('variations') as HTMLInputElement;
const runBtn = document.getElementById('runBtn') as HTMLButtonElement;
const zipBtn = document.getElementById('zipBtn') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;
const promptJsonEl = document.getElementById('prompt-json') as HTMLPreElement;
const imageGallery = document.getElementById('image-gallery') as HTMLDivElement;


// --- Gemini API Initialization ---
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
const textModel = 'gemini-2.5-flash';
const imageModel = 'imagen-3.0-generate-002';

// --- Helper Functions ---

/**
 * Updates the status message and loading state of buttons.
 */
function updateStatus(message: string, loading = false) {
    statusEl.textContent = message;
    runBtn.disabled = loading;
    if (!loading) {
        const hasImages = imageGallery.childElementCount > 0;
        zipBtn.disabled = !hasImages;
    } else {
        zipBtn.disabled = true;
    }
}

/**
 * Converts a size string (e.g., "1024x768") to a valid aspect ratio string.
 */
function getAspectRatio(sizeString: string): '1:1' | '3:4' | '4:3' | '16:9' | '9:16' {
    const parts = sizeString.split('x').map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        const [width, height] = parts;
        const ratio = width / height;
        if (ratio > 1.7) return '16:9'; // ~1.77
        if (ratio > 1.3) return '4:3';  // ~1.33
        if (ratio === 1) return '1:1';
        if (ratio > 0.7) return '3:4';  // 0.75
        return '9:16'; // ~0.56
    }
    return '1:1'; // Default
}


/**
 * Generates a structured JSON of prompts using the text model.
 */
async function generatePromptStructure(inputs: Record<string, string | number>) {
    const systemInstruction = `You are an expert creative director specializing in generating consistent visual identities for brands. Your task is to take high-level brand information and a list of themes, and convert them into a structured JSON object containing detailed, actionable prompts for an image generation AI. Adhere strictly to the provided JSON schema.`;

    const userPrompt = `
    Based on the following brand information, generate a JSON object with a base style and a series of image prompts.

    DATA:
    - Brand: ${inputs.brandName}
    - Visual Identity (Descriptors): ${inputs.visualIdentity}
    - Color Palette: ${inputs.colorPalette}
    - Art Style: ${inputs.artStyle}
    - Size: ${inputs.size}
    - Themes (one per line):\n${inputs.themes}

    TASK:
    1) Create a single, unified "base_style" description incorporating all brand information. This style must be detailed enough to ensure visual consistency.
    2) For each theme, create a prompt object in the "prompts" array.
    3) The "subject" should be a concise description derived from the theme.
    4) The "positive_prompt" must combine the "base_style" with the "subject" and include professional details for camera/angle, lighting, composition, and textures.
    5) The "negative_prompt" must list elements to avoid, like "blurry, low quality, bad anatomy, text, watermarks".
    6) Use the provided "size" for every prompt object. Do not include a seed.
    7) The final output must be ONLY the JSON object.
    `;

    const schema = {
        type: Type.OBJECT,
        properties: {
            base_style: { type: Type.STRING, description: "A single, detailed description of the visual style." },
            prompts: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        theme: { type: Type.STRING },
                        subject: { type: Type.STRING },
                        positive_prompt: { type: Type.STRING },
                        negative_prompt: { type: Type.STRING },
                        size: { type: Type.STRING },
                    },
                    required: ["theme", "subject", "positive_prompt", "negative_prompt", "size"],
                },
            },
        },
        required: ["base_style", "prompts"],
    };

    const response = await ai.models.generateContent({
        model: textModel,
        contents: userPrompt,
        config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: schema,
        },
    });

    const jsonText = response.text;
    promptJsonEl.textContent = JSON.stringify(JSON.parse(jsonText), null, 2);
    return JSON.parse(jsonText);
}

/**
 * Main function to generate the sequence of images.
 */
async function generateSequence() {
    updateStatus('Starting generation...', true);
    imageGallery.innerHTML = '';
    promptJsonEl.textContent = 'Generating prompt structure...';

    try {
        const inputs = {
            brandName: brandNameEl.value,
            visualIdentity: visualIdentityEl.value,
            colorPalette: colorPaletteEl.value,
            artStyle: artStyleEl.value,
            size: sizeEl.value,
            themes: themesEl.value,
            variations: parseInt(variationsEl.value, 10),
        };

        const promptData = await generatePromptStructure(inputs);

        let imageCounter = 0;
        const totalImages = promptData.prompts.length * inputs.variations;

        for (const prompt of promptData.prompts) {
            updateStatus(`Generating images for theme: "${prompt.theme}" (${imageCounter}/${totalImages})`, true);

            const combinedPrompt = `${prompt.positive_prompt} --no ${prompt.negative_prompt}`;
            
            const imageResponse = await ai.models.generateImages({
                model: imageModel,
                prompt: combinedPrompt,
                config: {
                    numberOfImages: inputs.variations,
                    aspectRatio: getAspectRatio(prompt.size),
                    outputMimeType: 'image/jpeg',
                },
            });

            imageResponse.generatedImages.forEach((generatedImage: GeneratedImage) => {
                if (generatedImage.image?.imageBytes) {
                    const src = `data:image/jpeg;base64,${generatedImage.image.imageBytes}`;
                    const img = new Image();
                    img.src = src;
                    img.alt = prompt.theme;
                    imageGallery.appendChild(img);
                    imageCounter++;
                }
            });
        }

        updateStatus(`Generation complete! ${totalImages} images created.`, false);

    } catch (error) {
        console.error("Error during generation:", error);
        const errorMessage = error instanceof Error ? error.message : "An unknown error occurred.";
        updateStatus(`Error: ${errorMessage}`, false);
        promptJsonEl.textContent = `Error: Could not generate prompts or images. See console for details.`;
    }
}

/**
 * Downloads all generated images as a ZIP file.
 */
async function downloadZip() {
    if (imageGallery.childElementCount === 0) return;

    updateStatus('Creating ZIP file...', true);
    const zip = new JSZip();
    const images = imageGallery.querySelectorAll('img');
    
    images.forEach((img, index) => {
        const theme = img.alt || 'image';
        // Sanitize filename
        const filename = `${theme.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_${index + 1}.jpg`;
        const base64Data = img.src.split(',')[1];
        zip.file(filename, base64Data, { base64: true });
    });

    try {
        const content = await zip.generateAsync({ type: 'blob' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(content);
        const brandName = brandNameEl.value.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'image_sequence';
        link.download = `${brandName}.zip`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        updateStatus('ZIP file downloaded.', false);
    } catch (error) {
        console.error("Error creating ZIP:", error);
        updateStatus('Error creating ZIP file.', false);
    }
}


// --- Event Listeners ---
runBtn.addEventListener('click', generateSequence);
zipBtn.addEventListener('click', downloadZip);

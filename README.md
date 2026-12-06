# VisionForge
### Synthetic Industrial Visual Reasoning Benchmark | Innodata AI Hackathon 2026

**Visual Task Factory — Building reproducible benchmarks to evaluate how well vision models understand industrial defects.**

VisionForge is a synthetic industrial visual reasoning benchmark designed to test the visual understanding and reasoning capabilities of multimodal AI models in manufacturing inspection scenarios.

It generates reproducible metal plate images, introduces controlled defects, creates pixel-level segmentation masks, derives measurable ground-truth answers, and evaluates vision models without exposing the reference answers.

The goal is simple: **test whether an AI model can actually see, count, distinguish, locate, and reason about industrial defects.**

---

## 1. The Problem

Manufacturing inspection plays a critical role in product quality, equipment reliability, and operational safety. Defects such as scratches, cracks, dents, and corrosion can lead to product returns, structural failures, leaks, and safety risks.

However, evaluating the visual reasoning capabilities of multimodal AI models is challenging.

A model must do more than recognize an image as a metal surface. It should be able to:

- Identify different types of defects.
- Count multiple defects accurately.
- Distinguish visually similar defects, such as scratches and cracks.
- Locate defects within the image.
- Estimate defect area and severity.
- Ignore harmless visual distractions, such as faint stains.
- Answer inspection questions using visual evidence.

**VisionForge addresses this evaluation challenge by creating controlled, measurable, and reproducible visual reasoning tasks.**

It is an evaluation benchmark, not a production-ready industrial defect detection system.

---

## 2. Key Features

### Synthetic Industrial Image Generation
- Generates metal plates made from stainless steel, aluminium, iron, copper, and galvanized metal.
- Supports brushed, cast, and polished surface textures.
- Provides five different lighting configurations.
- Uses reproducible seeds and scenarios to regenerate identical scenes.

### Controlled Defect Generation
Generates six types of industrial defects:

- Scratches
- Dents
- Corrosion
- Cracks
- Deformation
- Missing fasteners

It also introduces harmless visual distractors, such as faint stains, which are deliberately excluded from defect ground truth.

### Ground-Truth Measurement
Uses segmentation masks to calculate:

- Defect bounding boxes
- Defect area
- Severity based on mask area bands
- Spatial location and image quadrant
- Visual contrast

These measurements provide the reference answers used during evaluation.

### Visual Reasoning Question Generation
Generates questions across multiple categories:

- Classification
- Counting
- Localization
- Comparison
- Spatial reasoning
- Multi-step reasoning
- Inspection-policy reasoning

Questions are generated only when the underlying measurements support a defensible answer.

### Scene-Based Difficulty Classification
Tasks are assigned one of three difficulty levels:

- **Basic:** Relatively simple defect identification and counting.
- **Intermediate:** More complex defect combinations and spatial reasoning.
- **Advanced:** Greater defect variety, tiny defects, visually similar defects, and distracting elements.

Difficulty is determined from scene characteristics rather than random assignment.

### Benchmark Validation
VisionForge validates generated tasks by checking:

- Image integrity
- Bounding-box correctness
- Defect counts
- Segmentation masks
- Ground-truth answer consistency

It also includes negative tests for incorrect boxes, counts, areas, missing masks, removed overlays, and missing images.

---

## 3. Vision Model Evaluation

VisionForge evaluates multimodal vision models through a server-side Groq integration.

**Default model:** `qwen/qwen3.8-27b`

When `GROQ_API_KEY` is configured, the application sends the generated image and associated questions to the model. Reference answers remain hidden from the evaluated model.

### Evaluation Metrics

- **Exact Match:** Evaluates classification labels and other exact-answer fields.
- **Counting Accuracy:** Checks whether the predicted defect count matches the reference count.
- **Bounding-Box IoU:** Measures localization overlap using percentage-based bounding boxes.
- **IoU Pass Threshold:** 0.4.

Unparsed responses remain unscored instead of being treated as correct or incorrect.

### Fair Evaluation

The model receives only the image and questions. It does not receive segmentation masks, reference measurements, or expected answers.

This separation helps ensure that evaluation measures the model's visual reasoning rather than its ability to reproduce supplied ground truth.

---

## 4. Analytics and Export

VisionForge provides analytics for stored evaluation runs, including:

- Performance by difficulty level
- Performance by question category
- Defect-type distribution
- Lighting-condition analysis
- Evaluation sample size

It supports multiple export formats:

| Export | Contents |
|---|---|
| Researcher JSON | Benchmark data, measurements, and reference answers |
| Model Pack | Images and questions without reference answers |
| CSV | Structured benchmark and evaluation data |
| Evaluation Report | Evaluation results and summaries |

---

## 5. Technology Stack

| Technology | Purpose |
|---|---|
| React | User interface |
| TypeScript | Application logic and type safety |
| TanStack Start | Application framework and server functions |
| Vite | Development and build tooling |
| Tailwind CSS | UI styling |
| Recharts | Analytics and visualizations |
| Groq API | Multimodal model evaluation |
| Node.js Test Runner | Automated generator and scoring tests |

Image generation, question generation, validation, and scoring work locally without requiring an API key. Groq integration is optional and requires a server-side API key.

---

## 6. Groq Configuration

Set the following environment variables on the server:

```env
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=qwen/qwen3.8-27b
```

`GROQ_MODEL` is optional. If omitted, VisionForge uses `qwen/qwen3.8-27b` by default.

The API key is accessed through a server function and must never be placed in frontend code or committed to the public repository.

The model is instructed to return structured JSON in the following format:

```json
{
  "answers": [
    {
      "question_id": "q1",
      "answer": 2,
      "explanation": "Two defects are visible."
    }
  ]
}
```

---

## 7. Getting Started

### Prerequisites
- Node.js
- npm

### Installation

Clone the repository:

```bash
git clone https://github.com/NileshHI-coder/VISIONFORGE.git
```

Navigate to the project directory:

```bash
cd VISIONFORGE
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open the application:

```text
http://127.0.0.1:8080
```

### Generate Your First Benchmark

1. Open the dashboard.
2. Select **Add starter benchmark** to generate 12 reproducible synthetic inspection tasks.
3. Explore generated images and their associated questions.
4. Open **Evaluate**.
5. Select **Score naive baseline** to evaluate a fixed prediction baseline that does not inspect the image.

The naive baseline provides a reference floor for comparison. It is not a vision-model evaluation result.

---

## 8. Automated Testing

Run the generator test suite:

```bash
node --experimental-strip-types --test src/lib/visionforge/engine.test.ts
```

The tests cover:

- Reproducible image generation
- Segmentation-mask-aligned bounding boxes
- Three-defect scene
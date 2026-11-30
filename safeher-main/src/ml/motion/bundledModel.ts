import type { SerialisedModel } from '@/ml/motion/types';

/**
 * The trained motion model, bundled with the app.
 *
 * No model ships in this repository, because none has been trained: doing so
 * would require recordings from several people, and shipping weights fitted to
 * synthetic data would make the app look like it detects motion when it does not.
 *
 * To enable motion detection:
 *   1. Record sessions with Settings -> Diagnostics -> Record training data.
 *   2. Copy the exported CSVs to ml-training/data/raw/<LABEL>/<subject>__<session>.csv
 *   3. cd ml-training && python src/train.py
 *   4. Copy models/motion-mlp-v1.json into assets/models/
 *   5. Replace the two lines below with:
 *        import model from '@/assets/models/motion-mlp-v1.json';
 *        export const bundledModel = model as SerialisedModel;
 *
 * Until then the app reports motion detection as unavailable rather than
 * pretending to run.
 */
export const bundledModel: SerialisedModel | null = null;

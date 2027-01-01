import { model, Schema, type ClientSession } from 'mongoose';

interface Counter {
  _id: string;
  seq: number;
}

const counterSchema = new Schema<Counter>(
  { _id: { type: String, required: true }, seq: { type: Number, required: true } },
  { versionKey: false },
);
const CounterModel = model('Counter', counterSchema, 'counters');

/**
 * Takes the next numbers of a series and returns the first. In a transaction there are no gaps,
 * because a failure also undoes the numbers. Requests for the same series wait for each other.
 */
export async function takeNumbers(
  key: string,
  count: number,
  session: ClientSession,
): Promise<number> {
  const { seq } = await CounterModel.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: count } },
    { upsert: true, returnDocument: 'after', session },
  )
    .lean<Counter>()
    .orFail()
    .exec();
  return seq - count + 1;
}

export const nextNumber = (key: string, session: ClientSession) => takeNumbers(key, 1, session);

import mongoose from 'mongoose';
const { Schema, model } = mongoose;
export const User = model('User', new Schema({
  email: { type: String, unique: true, lowercase: true, required: true },
  name: String, hash: String,
  role: { type: String, enum: ['fan', 'admin'], default: 'fan' }
}));
const ball = new Schema({
  matchId: String, seq: Number, cycle: Number, innings: Number, over: Number,
  batter: String, bowler: String, runs: Number, extra: String, wicket: Boolean,
  state: Object, at: Date, commentary: String
}, { minimize: false });
ball.index({ matchId: 1, seq: 1 }, { unique: true });
export const Ball = model('Ball', ball);

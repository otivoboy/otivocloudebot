import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  Download,
  Hash,
  Percent,
  Play,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';

const STORAGE_KEY = 'bot_builder_persistent_workspace';

interface ReadyBotEntry {
  id: string;
  name: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  color: string;
  xmlUrl: string;
}

interface SavedUserBot {
  id: string;
  name: string;
  description?: string;
  xml: string;
  timestamp: number;
}

interface ReadyBotsPageProps {
  onImportToBuilder: () => void;
}

const BOTS: ReadyBotEntry[] = [
  {
    id: 'AUTO C4',
    name: 'AUTO C4 Strategy',
    description: 'A simple strategy that consistently purchases Under 9 contracts.',
    icon: TrendingDown,
    color: 'text-green-500',
    xmlUrl: '/bots/auto_c4_otivo.xml',
  },
  {
    id: 'Accumulator',
    name: 'Accumulator Barrier',
    description: 'A simple strategy that consistently purchases Accumulator contracts.',
    icon: TrendingUp,
    color: 'text-red-500',
    xmlUrl: '/bots/accumulator_barrier.xml',
  },
  {
    id: 'matches',
    name: 'Digit Matches',
    description: 'Predicts that the last digit will match your prediction.',
    icon: Hash,
    color: 'text-blue-500',
    xmlUrl: '/bots/matches_bot.xml',
  },
  {
    id: 'differs',
    name: 'Digit Differs',
    description: 'Predicts that the last digit will differ from your prediction.',
    icon: Activity,
    color: 'text-purple-500',
    xmlUrl: '/bots/differs_bot.xml',
  },
  {
    id: 'Over 2',
    name: 'Over 2 pro',
    description:
      'Analyzes that If the last digits will be 0,1,2. If it is, it buys an Over 2 contract.',
    icon: Percent,
    color: 'text-green-500',
    xmlUrl: '/bots/over_2_pro.xml',
  },
  {
    id: 'Hybrid Code',
    name: 'Hybrid Code',
    description:
      'Runs hybrid strategies across multiple contract types using coded signal logic for adaptive trade execution.',
    icon: ArrowDownRight,
    color: 'text-orange-500',
    xmlUrl: '/bots/Hybrid_Code.xml',
  },
  {
    id: 'even',
    name: 'Digit Even',
    description: 'Predicts that the last digit will be an even number.',
    icon: Percent,
    color: 'text-indigo-500',
    xmlUrl: '/bots/even_odd.xml',
  },
  {
    id: 'Hybrid bot',
    name: 'Hybrid Bot',
    description: 'This switches different contract types.',
    icon: Hash,
    color: 'text-pink-500',
    xmlUrl: '/bots/hybrid-strategy.xml',
  },
  {
    id: 'Rise_Fall Counter',
    name: 'Rise_Fall Counter',
    description: 'Tracks rising and falling trends in the market.',
    icon: TrendingUp,
    color: 'text-cyan-500',
    xmlUrl: '/bots/rise_fall_counter.xml',
  },
  {
    id: 'Even_Odd Counter',
    name: 'Even_Odd Counter',
    description: 'A more advanced Even_Odd Counter Strategy.',
    icon: Activity,
    color: 'text-emerald-500',
    xmlUrl: '/bots/Even_Odd_Counter.xml',
  },
];

export const ReadyBotsPage: React.FC<ReadyBotsPageProps> = ({ onImportToBuilder }) => {
  const [userBots, setUserBots] = useState<SavedUserBot[]>([]);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('user_ready_bots');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setUserBots(parsed);
      } catch (e) {
        console.error('Failed to parse user bots', e);
      }
    }
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 4000);
    return () => clearTimeout(t);
  }, [statusMessage]);

  const handleImport = async (bot: ReadyBotEntry) => {
    try {
      const response = await fetch(bot.xmlUrl);
      if (!response.ok) throw new Error('Failed to fetch bot XML');
      const xmlText = await response.text();

      localStorage.setItem(STORAGE_KEY, xmlText);
      localStorage.setItem('loaded_bot_info', JSON.stringify({ id: bot.id, name: bot.name }));
      onImportToBuilder();
    } catch (error) {
      console.error('Error importing bot:', error);
      setStatusMessage({
        type: 'error',
        text: 'Failed to import bot XML. Please try again.',
      });
    }
  };

  const handleImportXml = (bot: SavedUserBot) => {
    localStorage.setItem(STORAGE_KEY, bot.xml);
    localStorage.setItem('loaded_bot_info', JSON.stringify({ id: bot.id, name: bot.name }));
    onImportToBuilder();
  };

  const deleteUserBot = (id: string) => {
    const updated = userBots.filter((b) => b.id !== id);
    setUserBots(updated);
    localStorage.setItem('user_ready_bots', JSON.stringify(updated));
  };

  const handleUploadXmlFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const xml = String(reader.result || '');
        if (!xml.includes('<xml') && !xml.includes('<block')) {
          setStatusMessage({
            type: 'error',
            text: `"${file.name}" is not a valid Blockly XML bot file.`,
          });
          return;
        }
        const entry: SavedUserBot = {
          id: `user-bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name.replace(/\.xml$/i, ''),
          description: 'Uploaded XML strategy',
          xml,
          timestamp: Date.now(),
        };
        setUserBots((prev) => {
          const updated = [entry, ...prev];
          localStorage.setItem('user_ready_bots', JSON.stringify(updated));
          return updated;
        });
        setStatusMessage({
          type: 'success',
          text: `Uploaded "${entry.name}" to Your Saved Bots.`,
        });
      };
      reader.readAsText(file);
    });

    e.target.value = '';
  };

  return (
    <div className="min-h-full bg-[#0e0e0e] text-white p-4 sm:p-6 lg:p-12 rounded-xl border border-[#1F2937]">
      <div className="max-w-7xl mx-auto">
        {statusMessage && (
          <div
            className={`mb-6 flex items-center justify-between rounded-lg border px-4 py-3 text-sm font-medium ${
              statusMessage.type === 'error'
                ? 'border-[#ff444f]/60 bg-[#2a0f14] text-[#ff9aa2]'
                : 'border-[#00a79e]/60 bg-[#082422] text-[#5eead4]'
            }`}
          >
            <span>{statusMessage.text}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="opacity-70 hover:opacity-100"
            >
              <X size={16} />
            </button>
          </div>
        )}

        <header className="mb-12 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6">
          <div>
            <h1 className="text-4xl font-bold mb-4">Ready Bots</h1>
            <p className="text-[#aaaaaa] text-lg max-w-2xl">
              Choose from our collection of pre-built strategies or upload your own saved XML bots.
              Click &quot;Import&quot; to load any bot directly into the Bot Builder.
            </p>
          </div>

          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xml"
              multiple
              onChange={handleUploadXmlFiles}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center space-x-2 bg-[#ff444f] hover:bg-[#ff444f]/90 text-white px-5 py-3 rounded-lg text-sm font-bold transition-colors shadow-lg cursor-pointer"
            >
              <Upload size={18} />
              <span>Upload XML Bot</span>
            </button>
          </div>
        </header>

        {userBots.length > 0 && (
          <section className="mb-16">
            <h2 className="text-2xl font-bold mb-8 flex items-center">
              <Zap className="mr-3 text-[#ff444f]" />
              Your Saved Bots
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {userBots.map((bot, idx) => (
                <motion.div
                  key={bot.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.05 }}
                  className="bg-[#151717] border border-[#2d2f2f] rounded-xl p-6 hover:border-[#ff444f]/50 transition-all group relative"
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="p-3 rounded-lg bg-[#0e0e0e] text-[#ff444f]">
                      <Activity size={24} />
                    </div>
                    <div className="flex space-x-2">
                      <button
                        type="button"
                        onClick={() => deleteUserBot(bot.id)}
                        className="p-2 text-[#666666] hover:text-red-500 transition-colors cursor-pointer"
                        title="Delete Bot"
                      >
                        <Trash2 size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleImportXml(bot)}
                        className="flex items-center space-x-2 bg-[#ff444f] hover:bg-[#ff444f]/90 text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors cursor-pointer"
                      >
                        <Play size={16} />
                        <span>Import</span>
                      </button>
                    </div>
                  </div>

                  <h3 className="text-xl font-bold mb-2 group-hover:text-[#ff444f] transition-colors">
                    {bot.name}
                  </h3>
                  <p className="text-[#aaaaaa] text-sm leading-relaxed">
                    {bot.description || 'Custom saved strategy'}
                  </p>

                  <div className="mt-6 pt-6 border-t border-[#2d2f2f] flex items-center justify-between text-xs text-[#666666]">
                    <span className="flex items-center">
                      <TrendingUp size={12} className="mr-1" />
                      Saved on {new Date(bot.timestamp).toLocaleDateString()}
                    </span>
                    <span className="bg-[#0e0e0e] px-2 py-1 rounded border border-[#2d2f2f]">
                      User Bot
                    </span>
                  </div>
                </motion.div>
              ))}
            </div>
          </section>
        )}

        <h2 className="text-2xl font-bold mb-8 flex items-center">
          <TrendingUp className="mr-3 text-[#00a79e]" />
          Pre-built Strategies
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {BOTS.map((bot, idx) => {
            const Icon = bot.icon;
            return (
              <motion.div
                key={bot.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                className="bg-[#151717] border border-[#2d2f2f] rounded-xl p-6 hover:border-[#ff444f]/50 transition-all group"
              >
                <div className="flex items-start justify-between mb-4">
                  <div className={`p-3 rounded-lg bg-[#0e0e0e] ${bot.color}`}>
                    <Icon size={24} />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleImport(bot)}
                    className="flex items-center space-x-2 bg-[#ff444f] hover:bg-[#ff444f]/90 text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors cursor-pointer"
                  >
                    <Download size={16} />
                    <span>Import</span>
                  </button>
                </div>

                <h3 className="text-xl font-bold mb-2 group-hover:text-[#ff444f] transition-colors">
                  {bot.name}
                </h3>
                <p className="text-[#aaaaaa] text-sm leading-relaxed">{bot.description}</p>

                <div className="mt-6 pt-6 border-t border-[#2d2f2f] flex items-center justify-between text-xs text-[#666666]">
                  <span className="flex items-center">
                    <Activity size={12} className="mr-1" />
                    Verified Strategy
                  </span>
                  <span className="bg-[#0e0e0e] px-2 py-1 rounded border border-[#2d2f2f]">
                    XML format
                  </span>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ReadyBotsPage;

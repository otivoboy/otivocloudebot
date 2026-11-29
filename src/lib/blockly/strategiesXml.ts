export const STORAGE_KEY = 'bot_builder_persistent_workspace';

export const DEFAULT_STRATEGY_XML = `
  <xml xmlns="https://developers.google.com/blockly/xml">
    <variables>
    </variables>
    <block type="trade_definition" x="50" y="50">
      <statement name="SUBMARKET">
        <block type="trade_definition_market">
          <field name="MARKET_LIST">synthetic_index</field>
          <field name="SUBMARKET_LIST">random_index</field>
          <field name="SYMBOL_LIST">1HZ10V</field>
          <next>
            <block type="trade_definition_tradetype">
              <field name="TRADETYPECAT_LIST">callput</field>
              <field name="TRADETYPE_LIST">callput</field>
              <next>
                <block type="trade_definition_contracttype">
                  <field name="TYPE_LIST">both</field>
                  <next>
                    <block type="trade_definition_candleinterval">
                      <field name="CANDLEINTERVAL_LIST">60</field>
                      <next>
                        <block type="trade_definition_restartbuysell">
                          <field name="TIME_MACHINE_ENABLED">FALSE</field>
                          <next>
                            <block type="trade_definition_restartonerror">
                              <field name="RESTARTONERROR">TRUE</field>
                            </block>
                          </next>
                        </block>
                      </next>
                    </block>
                  </next>
                </block>
              </next>
            </block>
          </next>
        </block>
      </statement>
      <statement name="TRADE_OPTIONS">
        <block type="trade_definition_tradeoptions">
          <field name="DURATIONTYPE_LIST">t</field>
          <field name="BARRIER_TYPE">offset_plus</field>
          <value name="DURATION">
            <shadow type="math_number">
              <field name="NUM">1</field>
            </shadow>
          </value>
          <value name="AMOUNT">
            <shadow type="math_number">
              <field name="NUM">0.35</field>
            </shadow>
          </value>
          <value name="BARRIER">
            <shadow type="math_number">
              <field name="NUM">0.5</field>
            </shadow>
          </value>
        </block>
      </statement>
    </block>
    <block type="before_purchase" x="50" y="650">
      <statement name="BEFOREPURCHASE_STACK">
        <block type="purchase">
          <field name="PURCHASE_LIST">RISE</field>
        </block>
      </statement>
    </block>
    <block type="during_purchase" x="700" y="50">
      <statement name="DURING_PURCHASE_STACK">
        <block type="controls_if">
          <value name="IF0">
            <block type="check_sell"></block>
          </value>
          <statement name="DO0">
            <block type="sell_at_market"></block>
          </statement>
        </block>
      </statement>
    </block>
    <block type="after_purchase" x="700" y="300">
      <statement name="AFTERPURCHASE_STACK">
        <block type="trade_again"></block>
      </statement>
    </block>
  </xml>
`;

export const PATTERN_STRATEGY_XML = `
  <xml xmlns="https://developers.google.com/blockly/xml">
    <variables>
    </variables>
    <block type="trade_definition" x="50" y="50">
      <statement name="SUBMARKET">
        <block type="trade_definition_market">
          <field name="MARKET_LIST">synthetic_index</field>
          <field name="SUBMARKET_LIST">random_index</field>
          <field name="SYMBOL_LIST">1HZ10V</field>
          <next>
            <block type="trade_definition_tradetype">
              <field name="TRADETYPECAT_LIST">digits</field>
              <field name="TRADETYPE_LIST">matchdiff</field>
              <next>
                <block type="trade_definition_contracttype">
                  <field name="TYPE_LIST">DIGITDIFF</field>
                  <next>
                    <block type="trade_definition_candleinterval">
                      <field name="CANDLEINTERVAL_LIST">60</field>
                      <next>
                        <block type="trade_definition_restartbuysell">
                          <field name="TIME_MACHINE_ENABLED">FALSE</field>
                          <next>
                            <block type="trade_definition_restartonerror">
                              <field name="RESTARTONERROR">TRUE</field>
                            </block>
                          </next>
                        </block>
                      </next>
                    </block>
                  </next>
                </block>
              </next>
            </block>
          </next>
        </block>
      </statement>
      <statement name="TRADE_OPTIONS">
        <block type="trade_definition_tradeoptions">
          <field name="DURATIONTYPE_LIST">t</field>
          <field name="BARRIER_TYPE">offset_plus</field>
          <value name="DURATION">
            <shadow type="math_number">
              <field name="NUM">1</field>
            </shadow>
          </value>
          <value name="AMOUNT">
            <shadow type="math_number">
              <field name="NUM">0.35</field>
            </shadow>
          </value>
          <value name="PREDICTION">
            <shadow type="math_number">
              <field name="NUM">9</field>
            </shadow>
          </value>
        </block>
      </statement>
    </block>
    <block type="before_purchase" x="50" y="650">
      <statement name="BEFOREPURCHASE_STACK">
        <block type="scan_volatility_markets">
          <field name="CRITERION">pattern_alignment</field>
          <field name="AUTO_SWITCH">TRUE</field>
          <next>
            <block type="controls_if">
              <mutation else="1"></mutation>
              <value name="IF0">
                <block type="check_digit_pattern_sequence">
                  <field name="PATTERN">differs9_under9_under8</field>
                </block>
              </value>
              <statement name="DO0">
                <block type="set_entry_armed">
                  <field name="ARMED">TRUE</field>
                  <next>
                    <block type="controls_if">
                      <value name="IF0">
                        <block type="is_entry_armed"></block>
                      </value>
                      <statement name="DO0">
                        <block type="purchase">
                          <field name="PURCHASE_LIST">DIGITDIFF</field>
                        </block>
                      </statement>
                    </block>
                  </next>
                </block>
              </statement>
              <statement name="ELSE">
                <block type="set_entry_armed">
                  <field name="ARMED">FALSE</field>
                </block>
              </statement>
            </block>
          </next>
        </block>
      </statement>
    </block>
    <block type="during_purchase" x="720" y="50">
      <statement name="DURING_PURCHASE_STACK">
        <block type="controls_if">
          <value name="IF0">
            <block type="check_sell"></block>
          </value>
          <statement name="DO0">
            <block type="sell_at_market"></block>
          </statement>
        </block>
      </statement>
    </block>
    <block type="after_purchase" x="720" y="300">
      <statement name="AFTERPURCHASE_STACK">
        <block type="rotate_volatility_market">
          <field name="CONDITION">on_win</field>
          <next>
            <block type="trade_again"></block>
          </next>
        </block>
      </statement>
    </block>
  </xml>
`;

export const HIGHER_LOWER_STRATEGY_XML = `
  <xml xmlns="https://developers.google.com/blockly/xml">
    <variables>
    </variables>
    <block type="trade_definition" x="50" y="50">
      <statement name="SUBMARKET">
        <block type="trade_definition_market">
          <field name="MARKET_LIST">synthetic_index</field>
          <field name="SUBMARKET_LIST">random_index</field>
          <field name="SYMBOL_LIST">1HZ10V</field>
          <next>
            <block type="trade_definition_tradetype">
              <field name="TRADETYPECAT_LIST">callput</field>
              <field name="TRADETYPE_LIST">higherlower</field>
              <next>
                <block type="trade_definition_contracttype">
                  <field name="TYPE_LIST">HIGHER</field>
                  <next>
                    <block type="trade_definition_candleinterval">
                      <field name="CANDLEINTERVAL_LIST">60</field>
                      <next>
                        <block type="trade_definition_restartbuysell">
                          <field name="TIME_MACHINE_ENABLED">FALSE</field>
                          <next>
                            <block type="trade_definition_restartonerror">
                              <field name="RESTARTONERROR">TRUE</field>
                            </block>
                          </next>
                        </block>
                      </next>
                    </block>
                  </next>
                </block>
              </next>
            </block>
          </next>
        </block>
      </statement>
      <statement name="TRADE_OPTIONS">
        <block type="trade_definition_tradeoptions">
          <field name="DURATIONTYPE_LIST">t</field>
          <field name="BARRIER_TYPE">offset_plus</field>
          <value name="DURATION">
            <shadow type="math_number">
              <field name="NUM">5</field>
            </shadow>
          </value>
          <value name="AMOUNT">
            <shadow type="math_number">
              <field name="NUM">0.35</field>
            </shadow>
          </value>
          <value name="BARRIER">
            <shadow type="math_number">
              <field name="NUM">0.37</field>
            </shadow>
          </value>
          <value name="TAKE_PROFIT">
            <shadow type="math_number">
              <field name="NUM">5</field>
            </shadow>
          </value>
          <value name="STOP_LOSS">
            <shadow type="math_number">
              <field name="NUM">10</field>
            </shadow>
          </value>
        </block>
      </statement>
    </block>
    <block type="before_purchase" x="720" y="50">
      <statement name="BEFOREPURCHASE_STACK">
        <block type="purchase">
          <field name="PURCHASE_LIST">HIGHER</field>
        </block>
      </statement>
    </block>
    <block type="after_purchase" x="720" y="250">
      <statement name="AFTERPURCHASE_STACK">
        <block type="controls_if">
          <mutation else="1"></mutation>
          <value name="IF0">
            <block type="contract_check_result">
              <field name="CHECK_RESULT">win</field>
            </block>
          </value>
          <statement name="DO0">
            <block type="notify">
              <field name="NOTIFICATION_TYPE">success</field>
              <field name="NOTIFICATION_SOUND">silent</field>
              <value name="MESSAGE">
                <shadow type="text">
                  <field name="TEXT">Higher Contract Won! Target Barrier breached.</field>
                </shadow>
              </value>
              <next>
                <block type="trade_again"></block>
              </next>
            </block>
          </statement>
          <statement name="ELSE">
            <block type="notify">
              <field name="NOTIFICATION_TYPE">warn</field>
              <field name="NOTIFICATION_SOUND">silent</field>
              <value name="MESSAGE">
                <shadow type="text">
                  <field name="TEXT">Contract Lost. Retrying...</field>
                </shadow>
              </value>
              <next>
                <block type="trade_again"></block>
              </next>
            </block>
          </statement>
        </block>
      </statement>
    </block>
  </xml>
`;

// Category flat indices:
// 0: Trade parameters
// 1: Purchase conditions
// 2: Sell conditions (optional)
// 3: Restart trading conditions
// 4: Analysis
// 5: Indicators
// 6: Utility
// 7: Logic
// 8: Math
// 9: Text
// 10: Lists
// 11: Variables (custom="VARIABLE")
// 12: Loops
// 13: Functions (custom="PROCEDURE")
export const TOOLBOX_XML = `
  <xml xmlns="https://developers.google.com/blockly/xml">
    <category name="Trade parameters" colour="#ffc107">
      <block type="trade_definition"></block>
      <block type="virtual_trade_manager">
        <field name="SEQUENCE_SWITCH">OFF</field>
        <field name="CONTINUOUS_SWITCH">OFF</field>
        <field name="TICK_LOSS_SWITCH">OFF</field>
        <field name="TICK_LOSS_COUNT">3</field>
        <field name="TICK_LOSS_WINDOW">10</field>
        <field name="TICK_LAST_RESULT">loss</field>
        <value name="VIRTUAL_LOSSES">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="REAL_TRADES">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="LOSSES_AFTER_REAL_LOSS">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="auto_stake">
        <value name="MARTINGALE">
          <shadow type="math_number">
            <field name="NUM">2</field>
          </shadow>
        </value>
        <value name="FALLBACK">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="trade_definition_market"></block>
      <block type="trade_definition_tradetype"></block>
      <block type="trade_definition_contracttype"></block>
      <block type="trade_definition_tradeoptions">
        <value name="DURATION">
          <shadow type="math_number">
            <field name="NUM">5</field>
          </shadow>
        </value>
        <value name="AMOUNT">
          <shadow type="math_number">
            <field name="NUM">0.35</field>
          </shadow>
        </value>
        <value name="PREDICTION">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="BARRIER">
          <shadow type="math_number">
            <field name="NUM">0.5</field>
          </shadow>
        </value>
        <value name="TAKE_PROFIT">
          <shadow type="math_number">
            <field name="NUM">0</field>
          </shadow>
        </value>
        <value name="STOP_LOSS">
          <shadow type="math_number">
            <field name="NUM">0</field>
          </shadow>
        </value>
      </block>
      <block type="trade_definition_accumulator">
        <value name="AMOUNT">
          <shadow type="math_number">
            <field name="NUM">10</field>
          </shadow>
        </value>
        <value name="TAKE_PROFIT">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="trade_definition_multiplier">
        <value name="AMOUNT">
          <shadow type="math_number">
            <field name="NUM">10</field>
          </shadow>
        </value>
      </block>
      <block type="multiplier_take_profit">
        <value name="AMOUNT">
          <shadow type="math_number">
            <field name="NUM">5</field>
          </shadow>
        </value>
      </block>
      <block type="multiplier_stop_loss">
        <value name="AMOUNT">
          <shadow type="math_number">
            <field name="NUM">5</field>
          </shadow>
        </value>
      </block>
      <block type="accu_tp_limit">
        <value name="PERCENT">
          <shadow type="math_number">
            <field name="NUM">50</field>
          </shadow>
        </value>
      </block>
      <block type="no_of_runs">
        <value name="NO_OF_RUNS">
          <shadow type="math_number">
            <field name="NUM">10</field>
          </shadow>
        </value>
      </block>
      <block type="trade_definition_switch_market"></block>
      <block type="scan_volatility_markets"></block>
      <block type="best_volatility_market"></block>
      <block type="rotate_volatility_market"></block>
      <block type="trade_definition_candleinterval"></block>
      <block type="trade_definition_restartbuysell"></block>
      <block type="trade_definition_restartonerror"></block>
    </category>
    <category name="Purchase conditions" colour="#4caf50">
      <block type="before_purchase"></block>
      <block type="scan_volatility_markets"></block>
      <block type="set_entry_armed"></block>
      <block type="is_entry_armed"></block>
      <block type="purchase"></block>
      <block type="purchase_dual"></block>
      <block type="purchase_over_under_dual">
        <value name="OVER_BARRIER">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="UNDER_BARRIER">
          <shadow type="math_number">
            <field name="NUM">8</field>
          </shadow>
        </value>
      </block>
      <block type="purchase_dual_with_barriers">
        <value name="BARRIER1">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="BARRIER2">
          <shadow type="math_number">
            <field name="NUM">8</field>
          </shadow>
        </value>
      </block>
      <block type="set_prediction_single">
        <value name="PREDICTION">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="set_prediction">
        <value name="PREDICTION">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="PREDICTION2">
          <shadow type="math_number">
            <field name="NUM">8</field>
          </shadow>
        </value>
      </block>
      <block type="set_barrier_offset">
        <value name="BARRIER">
          <shadow type="math_number">
            <field name="NUM">0.5</field>
          </shadow>
        </value>
      </block>
    </category>
    <category name="Sell conditions (optional)" colour="#f44336">
      <block type="during_purchase"></block>
      <block type="check_sell"></block>
      <block type="sell_at_market"></block>
      <block type="sell_price"></block>
      <block type="payout"></block>
      <block type="ask_price"></block>
      <block type="is_purchasing"></block>
      <block type="is_closed"></block>
    </category>
    <category name="Restart trading conditions" colour="#2196f3">
      <block type="after_purchase"></block>
      <block type="rotate_volatility_market"></block>
      <block type="scan_volatility_markets"></block>
      <block type="trade_again"></block>
      <block type="stop_bot"></block>
      <block type="contract_check_result"></block>
      <block type="is_purchasing"></block>
      <block type="is_closed"></block>
    </category>
    <category name="Analysis" colour="#9c27b0">
      <block type="tick_analysis"></block>
      <block type="scan_volatility_markets"></block>
      <block type="best_volatility_market"></block>
      <block type="check_digit_pattern_sequence"></block>
      <block type="set_entry_armed"></block>
      <block type="is_entry_armed"></block>
      <block type="consecutive_digits">
        <field name="COUNT">3</field>
      </block>
      <block type="last_digit"></block>
      <block type="lastDigitList"></block>
      <block type="last_digit_pattern"></block>
      <block type="digit_signal_pattern"></block>
      <block type="digit_pattern">
        <value name="SIGNAL">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="least_digit"></block>
      <block type="least_frequent_digit"></block>
      <block type="most_frequent_digit"></block>
      <block type="rise_fall_signal"></block>
      <block type="even_odd_signal"></block>
      <block type="over_under_signal"></block>
      <block type="differ_signal"></block>
      <block type="accumulator_signal"></block>
      <block type="accu_noise_calm_buy"></block>
      <block type="match_signal"></block>
      <block type="last_tick"></block>
      <block type="tick"></block>
      <block type="ticks"></block>
      <block type="ohlc"></block>
      <block type="read_ohlc"></block>
      <block type="read_ohlc_obj"></block>
      <block type="ohlc_values_in_list"></block>
      <block type="get_ohlc">
        <value name="INDEX">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="check_direction"></block>
      <block type="direction"></block>
      <block type="balance"></block>
      <block type="total_profit"></block>
      <block type="total_runs"></block>
      <block type="total_win"></block>
      <block type="total_loss"></block>
      <block type="get_payout"></block>
      <block type="stat"></block>
      <block type="stat_list"></block>
      <block type="consecutive_loss_count"></block>
      <block type="read_details"></block>
      <block type="is_candle_black"></block>
    </category>
    <category name="Indicators" colour="#9c27b0">
      <block type="sma">
        <value name="PERIOD">
          <shadow type="math_number">
            <field name="NUM">14</field>
          </shadow>
        </value>
      </block>
      <block type="ema">
        <value name="PERIOD">
          <shadow type="math_number">
            <field name="NUM">14</field>
          </shadow>
        </value>
      </block>
      <block type="bb">
        <value name="PERIOD">
          <shadow type="math_number">
            <field name="NUM">20</field>
          </shadow>
        </value>
        <value name="UPPER">
          <shadow type="math_number">
            <field name="NUM">2</field>
          </shadow>
        </value>
      </block>
      <block type="rsi_statement"></block>
      <block type="smaa_statement"></block>
      <block type="emaa_statement"></block>
      <block type="bba_statement"></block>
      <block type="rsia_statement"></block>
      <block type="macda_statement"></block>
      <block type="input_list"></block>
      <block type="period">
        <value name="PERIOD">
          <shadow type="math_number">
            <field name="NUM">14</field>
          </shadow>
        </value>
      </block>
      <block type="std_dev_multiplier_up">
        <value name="UPMULTIPLIER">
          <shadow type="math_number">
            <field name="NUM">2</field>
          </shadow>
        </value>
      </block>
      <block type="std_dev_multiplier_down">
        <value name="DOWNMULTIPLIER">
          <shadow type="math_number">
            <field name="NUM">2</field>
          </shadow>
        </value>
      </block>
      <block type="fast_ema_period">
        <value name="FAST_EMA_PERIOD">
          <shadow type="math_number">
            <field name="NUM">12</field>
          </shadow>
        </value>
      </block>
      <block type="slow_ema_period">
        <value name="SLOW_EMA_PERIOD">
          <shadow type="math_number">
            <field name="NUM">26</field>
          </shadow>
        </value>
      </block>
      <block type="signal_ema_period">
        <value name="SIGNAL_EMA_PERIOD">
          <shadow type="math_number">
            <field name="NUM">9</field>
          </shadow>
        </value>
      </block>
    </category>
    <category name="Utility" colour="#4caf50">
      <block type="controls_if"></block>
      <block type="logic_compare"></block>
      <block type="logic_operation"></block>
      <block type="block_holder"></block>
      <block type="console">
        <value name="MESSAGE">
          <shadow type="text">
            <field name="TEXT">Debug message</field>
          </shadow>
        </value>
      </block>
      <block type="epoch"></block>
      <block type="tick_delay">
        <value name="DELAY">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="totimestamp"></block>
      <block type="todatetime"></block>
    </category>
    <category name="Logic" colour="#4caf50">
      <block type="controls_if"></block>
      <block type="logic_compare"></block>
      <block type="logic_operation"></block>
      <block type="logic_negate"></block>
      <block type="logic_boolean"></block>
      <block type="logic_null"></block>
      <block type="logic_ternary"></block>
    </category>
    <category name="Math" colour="#4caf50">
      <block type="math_number"></block>
      <block type="math_number_positive"></block>
      <block type="math_arithmetic"></block>
      <block type="math_single"></block>
      <block type="math_round"></block>
      <block type="math_trig"></block>
      <block type="math_modulo"></block>
      <block type="math_constrain">
        <value name="LOW">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="HIGH">
          <shadow type="math_number">
            <field name="NUM">100</field>
          </shadow>
        </value>
      </block>
      <block type="math_random_int">
        <value name="FROM">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="TO">
          <shadow type="math_number">
            <field name="NUM">10</field>
          </shadow>
        </value>
      </block>
      <block type="math_number_property"></block>
      <block type="math_change">
        <value name="DELTA">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="math_constant"></block>
      <block type="math_random_float"></block>
      <block type="math_on_list"></block>
    </category>
    <category name="Text" colour="#4caf50">
      <block type="text"></block>
      <block type="text_join"></block>
      <block type="text_statement"></block>
      <block type="text_append"></block>
      <block type="text_length"></block>
      <block type="text_isEmpty"></block>
      <block type="text_indexOf"></block>
      <block type="text_charAt"></block>
      <block type="text_getSubstring"></block>
      <block type="text_changeCase"></block>
      <block type="text_trim"></block>
      <block type="text_print"></block>
      <block type="text_prompt_ext"></block>
      <block type="notify">
        <value name="MESSAGE">
          <shadow type="text">
            <field name="TEXT">abc</field>
          </shadow>
        </value>
      </block>
      <block type="notify_telegram"></block>
      <block type="totp_code"></block>
    </category>
    <category name="Lists" colour="#4caf50">
      <block type="lists_create_with"></block>
      <block type="lists_statement"></block>
      <block type="lists_repeat">
        <value name="NUM">
          <shadow type="math_number">
            <field name="NUM">5</field>
          </shadow>
        </value>
      </block>
      <block type="lists_getIndex"></block>
      <block type="lists_setIndex"></block>
      <block type="lists_indexOf"></block>
      <block type="lists_getSublist"></block>
      <block type="lists_split"></block>
      <block type="lists_sort"></block>
      <block type="lists_length"></block>
      <block type="lists_isEmpty"></block>
      <block type="lists_create_empty"></block>
    </category>
    <category name="Variables" colour="#4caf50" custom="VARIABLE">
      <block type="variables_set"></block>
      <block type="variables_get"></block>
      <block type="is_replace_variable"></block>
    </category>
    <category name="Loops" colour="#4caf50">
      <block type="controls_repeat"></block>
      <block type="controls_repeat_ext">
        <value name="TIMES">
          <shadow type="math_number">
            <field name="NUM">10</field>
          </shadow>
        </value>
      </block>
      <block type="controls_whileUntil"></block>
      <block type="controls_for">
        <value name="FROM">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
        <value name="TO">
          <shadow type="math_number">
            <field name="NUM">10</field>
          </shadow>
        </value>
        <value name="BY">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
      <block type="controls_forEach"></block>
      <block type="controls_flow_statements"></block>
      <block type="timeout">
        <value name="SECONDS">
          <shadow type="math_number">
            <field name="NUM">1</field>
          </shadow>
        </value>
      </block>
    </category>
    <category name="Functions" colour="#4caf50" custom="PROCEDURE">
      <block type="procedures_defnoreturn"></block>
      <block type="procedures_defreturn"></block>
      <block type="procedures_callnoreturn"></block>
      <block type="procedures_callreturn"></block>
      <block type="procedures_ifreturn"></block>
      <block type="loader"></block>
    </category>
  </xml>
`;
